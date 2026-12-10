/**
 * DraftServe stage 2: the AI, reached through Draft§erve Desktop.
 *
 * Runs in the background script. Each lint pass returns the spelling findings right
 * away, plus any AI lints already cached for the sentences in the text.
 * Sentences without a cached result are queued; when an answer arrives, the
 * tab is told to re-lint, and the cached AI lints are included from then on.
 */

import { categoryOf, SuggestionKind, type PageLint } from 'draftserve-page';
import { LRUCache } from 'lru-cache';
import {
	AiAvailability,
	type AiProblem,
	aiFindingHash,
	aiProblemMessage,
	HEALTH_TIMEOUT_MS,
	isPrivateAddress,
	MAX_KNOWN_CHARS,
	NOT_PRIVATE_MESSAGE,
	planChecks,
	proofread,
	type HealthResult,
	type ProofreadBody,
	type ProofreadResult,
	type ProxyLint,
	type Sentence,
	TOKEN_REJECTED_MESSAGE,
} from 'draftserve-engine';
import { appendError } from '../errorLog';
import { stripAiMarkup } from './aiMarkup';
import type { CheckLog } from './checkLog';

export const AI_GROUP = 'DraftServeAI';
export const AI_HASH_PREFIX = 'ai:';
export const AI_READY_MESSAGE = 'draftserveAiReady';

/** Every tab checks its text again (the AI or the instant checker is back): what was typed while
 * it was away gets checked without being edited. */
export function askTabsToCheckAgain(): void {
	chrome.tabs.query({}).then(
		(tabs) =>
			tabs.forEach((t) => {
				// A tab without Draft§erve (a page it can't run on) can't be told; nothing to do.
				if (t.id != null) chrome.tabs.sendMessage(t.id, { kind: AI_READY_MESSAGE }).catch(() => {});
			}),
		(e) => appendError({ what: "Draft§erve couldn't list the tabs to check again.", details: { error: String(e) } }),
	);
}

/** Optional AI checks the writer can switch on or off (Options → What to check). */
export type AiChecks = { punctuation: boolean };

export type AiSettings = { enabled: boolean; proxyUrl: string; token: string; checks: AiChecks };
export type AiState = 'off' | 'ok' | 'offline' | 'unauthorized' | 'no-token';
export type AiStatus = {
	state: AiState;
	pending: number;
	detail?: string;
	logging: boolean;
	/** Why the AI can't be used (or is slow), and the words for the user. */
	problem?: AiProblem;
	message?: string;
	/** Whether Draft§erve Desktop can check now, added by the background script. */
	checker?: 'starting' | 'ready' | 'failed';
	checkerError?: string;
	/** What to tell the user when the checker couldn't start. */
	checkerMessage?: string;
	/** Whether the AI checks grammar now ('cloud') or nothing does (null), added by the background
	 * script (markdown/archive/23-remove-grammar-model-plan.md). */
	contextChecker?: 'cloud' | null;
	/** Why the AI isn't checking grammar now, when it isn't (added by the background script). */
	grammarWhy?: string;
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
	enabled: true,
	proxyUrl: '',
	token: '',
	checks: { punctuation: true },
};

type Job = {
	key: string;
	tabId?: number;
	host: string;
	body: ProofreadBody;
	queuedAt: number;
};

const MAX_CONCURRENT = 2; // a small local llama.cpp server often has 2 slots
const STALE_MS = 30_000;

const PRETTY_KIND: Record<string, string> = {
	Grammar: 'Grammar',
	Agreement: 'Agreement',
	WordOrder: 'Word Order',
	Punctuation: 'Punctuation',
	Capitalization: 'Capitalization',
	WordChoice: 'Word Choice',
	Usage: 'Usage',
	Malapropism: 'Malapropism',
};

function escapeHtml(s: string): string {
	return s.replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
	);
}

/** Findings the AI should be told about as `known`: word-level, not style notes or long spans. */
function isWordLevel(l: PageLint): boolean {
	return (
		categoryOf(l.lint_kind).id !== 'clarity' && l.span.end - l.span.start <= MAX_KNOWN_CHARS
	);
}

/** How the cloud AI stage reaches cloud AI: through Draft§erve Desktop, never directly
 * (markdown/archive/15-cloud-and-retest-plan.md). Failures throw AiUnavailable. */
export type AiTransport = {
	send: (body: ProofreadBody) => Promise<ProofreadResult>;
	health: () => Promise<HealthResult>;
};

export class AiStage {
	constructor(
		private log: CheckLog,
		/** Cloud AI: the stage sends through this instead of to the proxy, and shares `shared`'s
		 * ignored findings and dictionary. */
		private readonly via?: { transport: AiTransport; shared: AiStage },
	) {
		this.avail = new AiAvailability(() => this.settings, {
			onBack: askTabsToCheckAgain,
			onUnauthorized: () => {
				this.state = 'unauthorized';
				this.detail = 'The proxy rejected the token.';
			},
			onChange: (problem, detail) => {
				if (this.avail.paused) this.cancelAll();
				// Only a pause is a failure; checks resuming isn't logged (markdown/archive/34-error-log-cleanup-plan.md).
				if (!problem) return;
				appendError({
					what: this.via ? `Cloud AI checks are paused: ${detail}` : aiProblemMessage(problem, this.settings.proxyUrl),
					details: { problem, detail, proxy: this.via ? 'Draft§erve Desktop (cloud AI)' : this.settings.proxyUrl },
				});
			},
		}, this.via ? () => this.via!.transport.health() : undefined);
	}

	private settings: AiSettings = DEFAULT_AI_SETTINGS;
	private dictionary = new Set<string>();
	private ignored = new Set<string>();
	/** sentence key → AI lints relative to the sentence */
	private results = new LRUCache<string, ProxyLint[]>({ max: 2000 });
	private queued = new Set<string>();
	private queue: Job[] = [];
	private running = 0;
	private state: AiState = 'ok';
	private detail?: string;
	/** Checks waiting for the proxy, to cancel when AI checks pause. */
	private inFlight = new Set<AbortController>();
	/** Pauses AI checks while the AI can't be used, and resumes them by itself when it's back. */
	private avail: AiAvailability;

	async load(): Promise<void> {
		const s = await chrome.storage.local.get({
			aiSettings: DEFAULT_AI_SETTINGS,
			aiIgnored: [],
			userDictionary: [],
		});
		this.settings = {
			...DEFAULT_AI_SETTINGS,
			...s.aiSettings,
			checks: { ...DEFAULT_AI_SETTINGS.checks, ...s.aiSettings?.checks },
		};
		this.ignored = new Set(s.aiIgnored);
		this.setDictionary(s.userDictionary);
	}

	getSettings(): AiSettings {
		return this.settings;
	}

	async setSettings(settings: AiSettings): Promise<void> {
		this.settings = {
			...DEFAULT_AI_SETTINGS,
			...settings,
			checks: { ...DEFAULT_AI_SETTINGS.checks, ...settings.checks },
		};
		this.avail.reset();
		this.state = 'ok';
		this.results.clear();
		await chrome.storage.local.set({ aiSettings: this.settings });
	}

	setDictionary(words: string[]): void {
		this.dictionary = new Set(words);
	}

	/** The personal dictionary, for the check stage too. */
	dictionaryWords(): Set<string> {
		return this.via ? this.via.shared.dictionaryWords() : this.dictionary;
	}

	status(): AiStatus {
		if (this.via) {
			// Cloud AI: no address or token here; Draft§erve Desktop holds the key.
			const problem = this.avail.paused ? this.avail.problem : undefined;
			return {
				state: problem ? 'offline' : 'ok',
				pending: this.queue.length + this.running,
				detail: problem ? this.avail.detail : undefined,
				logging: this.log.enabled,
				problem,
				message: problem ? `AI checks are paused: ${this.avail.detail}` : undefined,
			};
		}
		let state = this.state;
		if (!this.settings.enabled) state = 'off';
		else if (!this.settings.token) state = 'no-token';
		else if (state === 'ok' && this.avail.paused) state = 'offline';
		const problem = state === 'ok' || state === 'offline' ? this.avail.problem : undefined;
		const message =
			state === 'unauthorized'
				? TOKEN_REJECTED_MESSAGE
				: problem
					? aiProblemMessage(problem, this.settings.proxyUrl)
					: undefined;
		return {
			state,
			pending: this.queue.length + this.running,
			detail: problem ? this.avail.detail : this.detail,
			logging: this.log.enabled,
			problem,
			message,
		};
	}

	/** The popup opened: if the AI is paused, ask now whether it's back. */
	checkNow(): void {
		if (this.via || (this.settings.enabled && this.settings.token)) this.avail.checkNow();
	}

	/** Hashes of ignored AI and DraftServe-rule lints (both start with "ai:"). */
	ignoredHashes(): Set<string> {
		return this.via ? this.via.shared.ignoredHashes() : this.ignored;
	}

	isAiHash(contextHash: string): boolean {
		return contextHash.startsWith(AI_HASH_PREFIX);
	}

	async ignore(contextHash: string): Promise<void> {
		if (this.via) return this.via.shared.ignore(contextHash);
		this.ignored.add(contextHash);
		await chrome.storage.local.set({ aiIgnored: [...this.ignored] });
	}

	/** Call the proxy's /health (used by the Options page "Test" button). */
	async health(settings: AiSettings = this.settings): Promise<object> {
		// Never an AI off the private network (markdown/archive/15-cloud-and-retest-plan.md).
		if (!isPrivateAddress(settings.proxyUrl)) throw new Error(NOT_PRIVATE_MESSAGE);
		const r = await fetch(`${settings.proxyUrl.replace(/\/+$/, '')}/health`, {
			headers: { Authorization: `Bearer ${settings.token}` },
			signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
		});
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		return r.json();
	}

	/**
	 * AI lints for `text`, from the cache. Uncached sentences are queued and
	 * the tab is notified when their results arrive.
	 */
	collect(text: string, instantLints: PageLint[], tabId?: number, host = ''): PageLint[] {
		const { enabled, token } = this.settings;
		// Cloud AI runs whenever it's the checker in use; the AI's own switch and token are for the proxy.
		if (!this.via && (!enabled || !token)) return [];

		const extras = Object.entries(this.settings.checks)
			.filter(([, on]) => on)
			.map(([name]) => name);
		// Only word-level findings. A sentence-wide note ("This sentence is 46 words long") would
		// mark the whole sentence as already flagged, and the proxy would then drop every AI
		// correction inside it.
		const findings = instantLints
			.filter((l) => isWordLevel(l))
			.map((l) => ({ start: l.span.start, end: l.span.end, kind: l.lint_kind }));
		const out: PageLint[] = [];
		for (const { sentence, key, body } of planChecks(text, findings, this.dictionaryWords(), extras)) {
			const cached = this.results.get(key);
			if (cached) {
				for (const l of cached) {
					const lint = this.toUnpacked(text, sentence, l);
					if (!this.ignoredHashes().has(lint.context_hash)) out.push(lint);
				}
				continue;
			}

			// While the AI is paused, nothing is queued; when it's back, every tab checks again.
			if (this.queued.has(key) || this.avail.paused) continue;
			this.queued.add(key);
			this.queue.push({
				key,
				tabId,
				host,
				queuedAt: Date.now(),
				// The browser's check log is on: ask the proxy for its reasoning to store here.
				body: { ...body, debug: this.log.enabled },
			});
		}
		this.pump();
		return out;
	}

	private toUnpacked(text: string, sentence: Sentence, l: ProxyLint): PageLint {
		// Markdown markup out of the AI's words, by fixed rules, not by the prompt
		// (markdown/archive/57-ai-markup-flicker-warning-plan.md, step 57a). Nothing changes when Desktop already removed it.
		const replacement = stripAiMarkup(l.replacement, l.original);
		const topic = l.topic ? stripAiMarkup(l.topic, l.original) : l.topic;
		return {
			span: { start: sentence.start + l.start, end: sentence.start + l.end },
			message_html: escapeHtml(stripAiMarkup(l.message, l.original)),
			problem_text: l.original,
			lint_kind: l.lint_kind as PageLint['lint_kind'],
			lint_kind_pretty: PRETTY_KIND[l.lint_kind] ?? l.lint_kind,
			suggestions: [{ kind: SuggestionKind.Replace, replacement_text: replacement }],
			context_hash: aiFindingHash(sentence, l),
			source: text,
			severity: l.severity ?? 'error',
			topic: topic || undefined,
			// Which AI made it (markdown/archive/37-checker-identity-and-model-list-plan.md).
			checker: l.checker && typeof l.checker === 'object' ? { ...l.checker } : undefined,
			// The AI's own confidence (markdown/archive/53-suggestion-metrics-plan.md, step 2).
			confidence: typeof l.confidence === 'number' ? l.confidence : undefined,
		};
	}

	/** Run queued jobs, newest first, at most MAX_CONCURRENT at a time. */
	private pump(): void {
		while (this.running < MAX_CONCURRENT) {
			const job = this.queue.pop();
			if (!job) break;
			if (Date.now() - job.queuedAt > STALE_MS || this.avail.paused) {
				this.queued.delete(job.key);
				continue;
			}
			this.running++;
			this.run(job).finally(() => {
				this.running--;
				this.queued.delete(job.key);
				this.pump();
			});
		}
	}

	private async run(job: Job): Promise<void> {
		const { proxyUrl, token } = this.settings;
		const done = this.avail.started();
		const cancel = new AbortController();
		this.inFlight.add(cancel);
		try {
			const result = this.via ? await this.via.transport.send(job.body) : await proofread(proxyUrl, token, job.body, cancel.signal);
			if (result.kind === 'unauthorized') {
				this.state = 'unauthorized';
				this.detail = 'The proxy rejected the token.';
				return;
			}
			this.avail.ok();
			if (result.kind === 'too-long') {
				this.results.set(job.key, []); // too long for the model; don't retry
				return;
			}
			this.results.set(job.key, result.lints);
			if (this.log.enabled) this.log.addCheck(job.host, job.body, result.data, result.lints);
			this.state = 'ok';
			this.detail = undefined;
			this.notify(job.tabId);
		} catch (e) {
			// Cancelled because AI checks paused: the tab checks again when the AI is back.
			if (cancel.signal.aborted) return;
			// Pauses AI checks (unless it's only slow) until the AI is back; see AiAvailability.
			this.avail.failed(e);
			// Only slow: this sentence got no answer, so its tab asks again. (A pause cancels
			// everything instead, and the tabs check again when the AI is back.)
			if (!this.avail.paused) this.notify(job.tabId);
		} finally {
			this.inFlight.delete(cancel);
			done();
		}
	}

	/** AI checks paused: drop what's queued, and cancel checks still waiting for the proxy (they
	 * would only wait out their time limit, holding their sentences and the AI slots). */
	private cancelAll(): void {
		this.queue.forEach((j) => this.queued.delete(j.key));
		this.queue = [];
		for (const c of this.inFlight) c.abort();
	}

	private notify(tabId?: number): void {
		if (tabId === undefined) return;
		// A tab without Draft§erve (closed, or a page it can't run on) can't be told; nothing to do.
		chrome.tabs.sendMessage(tabId, { kind: AI_READY_MESSAGE }).catch(() => {});
	}

}
