/**
 * Draft§erve's check stage (markdown/archive/20-central-checking-plan.md): spelling is checked by Draft§erve
 * Desktop (Hunspell, with SymSpell's suggestions), asked through the hub connection. Grammar is the
 * AI's (the cloud stage); the grammar model was removed in 0.12.1
 * (markdown/archive/23-remove-grammar-model-plan.md).
 *
 * Each lint pass returns the cached findings for its sentences right away; unchecked sentences are
 * asked one at a time, newest first, and the tab is told to check again when an answer arrives.
 */

import { SPELLING_RULE, SuggestionKind, type PageLint, type PageLintGroups } from 'draftserve-page';
import { LRUCache } from 'lru-cache';
import { dictionaryWords, hash, type Sentence, splitSentences } from 'draftserve-engine';
import type { CheckAnswer, Finding } from '../background/hub';
import { AI_READY_MESSAGE } from './aiStage';

/** Ignored findings are kept with the AI's (their hashes start with "ai:"). */
export const CHECK_HASH_PREFIX = 'ai:ds:';

type Job = { key: string; sentence: Sentence; tabId?: number; queuedAt: number };

const STALE_MS = 30_000;

const KINDS = new Set(['Spelling', 'Grammar', 'Punctuation', 'Capitalization']);

function escapeHtml(s: string): string {
	return s.replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
	);
}

export class CheckStage {
	/** sentence key → Desktop's findings, relative to the sentence */
	private results = new LRUCache<string, Finding[]>({ max: 2000 });
	private queued = new Set<string>();
	private queue: Job[] = [];
	private running = false;

	constructor(
		/** Ask Draft§erve Desktop's checkers (through the hub). */
		private readonly ask: (text: string) => Promise<CheckAnswer>,
		/** Hashes of ignored findings (shared with the AI's). */
		private readonly ignored: () => Set<string>,
		/** The personal dictionary (the AI stage keeps it). */
		private readonly dictionary: () => Set<string>,
		/** Desktop couldn't answer: why. */
		private readonly unavailable: (reason: string) => void,
	) {}

	/** Findings are kept per sentence; a new choice of checker starts afresh. */
	clear(): void {
		this.results.clear();
		this.queue.forEach((j) => this.queued.delete(j.key));
		this.queue = [];
	}

	pending(): number {
		return this.queue.length + (this.running ? 1 : 0);
	}

	/** The cached spelling findings for `text`, in their own group (for
	 * the tag on cards). */
	collect(text: string, tabId?: number): PageLintGroups {
		const spelling: PageLint[] = [];
		for (const sentence of splitSentences(text)) {
			if (sentence.text.trim() === '') continue;
			const key = hash(`s\u001f${sentence.text}`);
			const cached = this.results.get(key);
			if (!cached) {
				if (!this.queued.has(key)) {
					this.queued.add(key);
					this.queue.push({ key, sentence, tabId, queuedAt: Date.now() });
				}
				continue;
			}
			// Desktop knows the dictionary too, but a word added here may not have reached it yet.
			const mine = dictionaryWords(sentence.text, this.dictionary());
			for (const f of cached) {
				if (mine.some((w) => w.start < f.end && f.start < w.end)) continue;
				const lint = this.toUnpacked(text, sentence, f);
				if (!this.ignored().has(lint.context_hash)) spelling.push(lint);
			}
		}
		void this.pump();
		const groups: PageLintGroups = {};
		if (spelling.length > 0) groups[SPELLING_RULE] = spelling;
		return groups;
	}

	private toUnpacked(text: string, sentence: Sentence, f: Finding): PageLint {
		const kind = KINDS.has(f.kind) ? f.kind : 'Grammar';
		const start = sentence.start + f.start;
		const end = sentence.start + f.end;
		return {
			span: { start, end },
			message_html: escapeHtml(f.message),
			problem_text: text.slice(start, end),
			lint_kind: kind as PageLint['lint_kind'],
			lint_kind_pretty: kind,
			suggestions: f.suggestions.map((s) => ({ kind: SuggestionKind.Replace, replacement_text: s })),
			context_hash: `${CHECK_HASH_PREFIX}${hash(`${sentence.text}\u001f${f.checker}\u001f${f.word}\u001f${f.suggestions.join('\u001e')}`)}`,
			source: text,
			severity: 'error',
		};
	}

	/** One sentence at a time, newest first (the desktop app checks them one by one anyway). */
	private async pump(): Promise<void> {
		if (this.running) return;
		this.running = true;
		try {
			for (let job = this.queue.pop(); job; job = this.queue.pop()) {
				if (Date.now() - job.queuedAt > STALE_MS) {
					this.queued.delete(job.key);
					continue;
				}
				const answer = await this.ask(job.sentence.text);
				this.queued.delete(job.key);
				if ('error' in answer) {
					// Nothing more is asked until Desktop is back; the tabs check again then.
					this.clear();
					this.unavailable(answer.error);
					return;
				}
				this.results.set(job.key, answer.findings);
				if (job.tabId !== undefined) {
					// A tab without Draft§erve (closed, or a page it can't run on) can't be told.
					chrome.tabs.sendMessage(job.tabId, { kind: AI_READY_MESSAGE }).catch(() => {});
				}
			}
		} finally {
			this.running = false;
		}
	}
}
