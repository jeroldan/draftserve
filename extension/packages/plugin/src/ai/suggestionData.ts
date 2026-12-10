/**
 * @file suggestionData.ts
 * @brief The browser's part of the suggestion data (markdown/archive/53-suggestion-metrics-plan.md, step 6). The same as
 * Draft§erve Desktop's SuggestionData.cs. Each Accept or Ignore on a Grammar Checker card or an AI card adds a
 * record. The records wait in the extension's storage and are sent to the suggestion service after each action
 * and when the background starts; when the service doesn't answer, they stay. The levels are fetched when the
 * background starts and when they are older than 5 minutes, and kept, so the last levels are used when the
 * service doesn't answer. Background only.
 */
import type { PageLint } from 'draftserve-page';
import { appendError } from '../errorLog';

/** @brief The service's address when Settings names none. */
export const DEFAULT_SUGGESTION_SERVICE = 'http://127.0.0.1:8098';

/** @brief The storage key of the service's address (Settings → AI). */
export const SUGGESTION_SERVICE_KEY = 'suggestionService';

/** @brief The group of an AI finding that matches no rule. */
const NO_RULE = 'No rule';

const QUEUE_KEY = 'suggestionQueue';
const LEVELS_KEY = 'suggestionLevels';
/** @brief The most records kept while the service can't be reached; the oldest go first. */
const MAX_QUEUE = 5000;
/** @brief The most records sent in one request (the service takes at most 500). */
const MAX_SEND = 500;
const LEVELS_EVERY_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 5000;

/** @brief A rule's level and whether its cards are shown. */
export type RuleLevel = { level: string; show: boolean };

/** @brief The finding fields a record needs (sent from the content script). */
export type SuggestionLint = Pick<PageLint, 'problem_text' | 'lint_kind' | 'severity' | 'topic' | 'confidence' | 'rule' | 'group' | 'aiAgrees' | 'sameFix' | 'aiKind'> & {
	/** True when the AI made the finding. */
	fromAi: boolean;
};

/**
 * @brief Text cut to a length.
 * @param text The text.
 * @param max The longest it can be.
 * @return The text, cut.
 */
function cut(text: string, max: number): string {
	return text.length <= max ? text : text.slice(0, max);
}

/** @brief Keeps records, sends them, and keeps the levels. */
export class SuggestionData {
	private levels: Record<string, RuleLevel> = {};
	private levelsAt = 0;
	private sending: Promise<void> | null = null;
	private readonly app: 'chrome' | 'firefox';

	constructor() {
		this.app = navigator.userAgent.includes('Firefox') ? 'firefox' : 'chrome';
	}

	/** @brief Reads the last levels, then sends waiting records and fetches new levels. */
	async load(): Promise<void> {
		try {
			const saved = (await chrome.storage.local.get({ [LEVELS_KEY]: {} }))[LEVELS_KEY];
			if (saved && typeof saved === 'object') this.levels = saved as Record<string, RuleLevel>;
		} catch (e) {
			console.error('Draft§erve: the suggestion levels could not be read', e);
		}
		void this.send();
		void this.fetchLevels();
	}

	/** @brief The service's address. */
	private async address(): Promise<string> {
		const saved = (await chrome.storage.local.get({ [SUGGESTION_SERVICE_KEY]: '' }))[SUGGESTION_SERVICE_KEY];
		return (typeof saved === 'string' && saved.trim() !== '' ? saved.trim() : DEFAULT_SUGGESTION_SERVICE).replace(/\/+$/, '');
	}

	/**
	 * @brief A rule's level, or undefined when it has none yet ("collecting"). Fetches new levels when the kept
	 * ones are older than 5 minutes.
	 * @param rule The rule id.
	 * @return Its level.
	 */
	levelOf(rule: string | undefined): RuleLevel | undefined {
		if (Date.now() - this.levelsAt > LEVELS_EVERY_MS) void this.fetchLevels();
		return rule ? this.levels[rule] : undefined;
	}

	/**
	 * @brief Adds a record for your response to a card, and sends the waiting records. Cards that are neither a
	 * rule's nor the AI's are not recorded. Never throws.
	 * @param action "accepted" or "ignored".
	 * @param lint The card's finding.
	 * @param fix The fix chosen, or null for Ignore.
	 */
	async record(action: 'accepted' | 'ignored', lint: SuggestionLint, fix: string | null): Promise<void> {
		try {
			const isRule = typeof lint.rule === 'string' && lint.rule !== '';
			if (!isRule && !lint.fromAi) return;
			const record = {
				id: crypto.randomUUID().replace(/-/g, ''),
				time: Date.now(),
				app: this.app,
				version: cut(chrome.runtime.getManifest().version, 20),
				rule: isRule ? cut(lint.rule!, 100) : null,
				group: isRule ? cut(lint.group || 'Unknown group', 100) : NO_RULE,
				words: cut(lint.problem_text ?? '', 200),
				fix: fix === null ? null : cut(fix, 200),
				aiAgrees: isRule && lint.aiAgrees === true,
				sameFix: isRule && typeof lint.sameFix === 'boolean' ? lint.sameFix : null,
				aiKind: (isRule ? lint.aiKind : lint.severity) ?? null,
				aiConfidence: typeof lint.confidence === 'number' ? Math.max(0, Math.min(100, Math.round(lint.confidence))) : null,
				lintKind: isRule ? null : cut(String(lint.lint_kind), 40),
				topic: lint.topic ? cut(lint.topic, 100) : null,
				action,
			};
			const queue = ((await chrome.storage.local.get({ [QUEUE_KEY]: [] }))[QUEUE_KEY] as unknown[]) ?? [];
			queue.push(record);
			await chrome.storage.local.set({ [QUEUE_KEY]: queue.slice(-MAX_QUEUE) });
			await this.send();
		} catch (e) {
			await appendError({ what: 'A suggestion record could not be kept.', details: { error: String(e) } });
		}
	}

	/** @brief Sends the waiting records, one send at a time. The records the service took are removed. */
	send(): Promise<void> {
		this.sending ??= this.sendNow().finally(() => (this.sending = null));
		return this.sending;
	}

	private async sendNow(): Promise<void> {
		try {
			const queue = ((await chrome.storage.local.get({ [QUEUE_KEY]: [] }))[QUEUE_KEY] as unknown[]) ?? [];
			if (queue.length === 0) return;
			const batch = queue.slice(0, MAX_SEND);
			const answer = await fetch(`${await this.address()}/records`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ records: batch }),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!answer.ok) {
				await appendError({ what: 'The suggestion service refused the records.', details: { status: answer.status, answer: (await answer.text()).slice(0, 500) } });
				return;
			}
			// Records added while sending stay: only the sent ones are removed.
			const now = ((await chrome.storage.local.get({ [QUEUE_KEY]: [] }))[QUEUE_KEY] as { id?: string }[]) ?? [];
			const sent = new Set(batch.map((r) => (r as { id?: string }).id));
			await chrome.storage.local.set({ [QUEUE_KEY]: now.filter((r) => !sent.has(r.id)) });
		} catch (e) {
			// The service isn't running or can't be reached: the records stay (decision 14).
			if (!(e instanceof TypeError) && !(e instanceof DOMException)) console.error('Draft§erve: sending the suggestion records failed', e);
		}
	}

	/** @brief Gets the levels from the service and keeps them. When it doesn't answer, the last levels stay. */
	async fetchLevels(): Promise<void> {
		this.levelsAt = Date.now();
		try {
			const answer = await fetch(`${await this.address()}/levels`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
			if (!answer.ok) throw new Error(`the service answered ${answer.status}`);
			const data = (await answer.json()) as { rules?: Record<string, RuleLevel> };
			const next: Record<string, RuleLevel> = {};
			for (const [rule, v] of Object.entries(data.rules ?? {}))
				if (v && typeof v.level === 'string') next[rule] = { level: v.level, show: typeof v.show === 'boolean' ? v.show : v.level !== 'hidden' };
			this.levels = next;
			await chrome.storage.local.set({ [LEVELS_KEY]: next });
		} catch (e) {
			// The service isn't running or can't be reached: the last levels stay in use (decision 14).
			if (!(e instanceof TypeError) && !(e instanceof DOMException)) console.error('Draft§erve: the suggestion levels could not be read', e);
		}
	}
}
