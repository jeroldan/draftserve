/**
 * @file grammarStage.ts
 * @brief Draft§erve's Grammar Checker in the browser (the Rust engine's WebAssembly build, grammarEngine.ts;
 * markdown/archive/37-checker-identity-and-model-list-plan.md, amendment 1).
 *
 * It is switched on (GRAMMAR_CHECKER_ENABLED, markdown/archive/51-rust-engine-plan.md, step 5): it checks each
 * sentence as it is typed (the checks are local), and every finding records which checker made it and that
 * checker's version, so a flagged finding says so in Settings → Flagged. Each sentence's findings are kept,
 * so a long text isn't checked again in full at every pass.
 *
 * The background gives it the Rust engine built from the rules saved in Settings (grammarRules.ts,
 * grammarEngine.ts), and a new one whenever the rules change. Until the first one is ready, it finds nothing.
 */

import { type CheckerRecord, GRAMMAR_RULE, SuggestionKind, type PageLint, type PageLintGroups } from 'draftserve-page';
import { hash, type Sentence, splitSentences } from 'draftserve-engine';
import { LRUCache } from 'lru-cache';
import { appendError } from '../errorLog';
import { type Finding, NAME } from './grammarEngine';

/** @brief Whether the Grammar Checker checks sentences: on since 0.15.0 (markdown/archive/51-rust-engine-plan.md, step 5). */
export const GRAMMAR_CHECKER_ENABLED = true;

/** @brief How many sentences' findings are kept. */
const CACHE_SIZE = 2000;

/** @brief Its findings' hashes start with this, so Ignore keeps them with the AI's ("ai:"). */
export const GRAMMAR_HASH_PREFIX = 'ai:ts:';

/** @brief Which checker made a finding: this one, at the version it was built with (named 'typescript' before
 * 0.14.3; markdown/archive/46-grammar-checker-rules-and-moby-plan.md, stage D). The version is the Rust engine's. */
export const GRAMMAR_CHECKER: CheckerRecord = { checker: 'grammar', name: NAME, version: __GRAMMAR_VERSION__ };

/**
 * @brief Escapes text for the card's message.
 * @param s The text.
 * @return The text, safe in HTML.
 */
function escapeHtml(s: string): string {
	return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** @brief Finds the problems in one sentence: a Grammar Checker's check(). */
export type SentenceCheck = (text: string) => Finding[];

export class GrammarStage {
	/** @brief Each sentence's findings from the current checker. */
	private readonly found = new LRUCache<string, Finding[]>({ max: CACHE_SIZE });

	/**
	 * @param ignored Hashes of ignored findings (shared with the AI's).
	 * @param enabled Whether to check (GRAMMAR_CHECKER_ENABLED; the tests may pass false).
	 * @param check The checker to use, or null to find nothing until use() gives one (the background, while
	 * it builds its checker).
	 */
	constructor(
		private readonly ignored: () => Set<string>,
		private readonly enabled: boolean = GRAMMAR_CHECKER_ENABLED,
		private check: SentenceCheck | null = null,
	) {}

	/**
	 * @brief Uses another checker from now on (the background, when the rules in Settings change). The kept
	 * findings were the old checker's, so they're dropped.
	 * @param check The new checker's check().
	 */
	use(check: SentenceCheck): void {
		this.check = check;
		this.found.clear();
	}

	/**
	 * @brief One sentence's findings, kept for the next pass.
	 * @param check The checker.
	 * @param sentence The sentence.
	 * @return The findings.
	 */
	private findingsOf(check: SentenceCheck, sentence: string): Finding[] {
		const kept = this.found.get(sentence);
		if (kept) return kept;
		const fresh = check(sentence);
		this.found.set(sentence, fresh);
		return fresh;
	}

	/**
	 * @brief The Grammar Checker's findings in the text, grouped under GRAMMAR_RULE.
	 * @param text The whole text.
	 * @return No groups while the checker is switched off, or when it found nothing.
	 */
	collect(text: string): PageLintGroups {
		const check = this.check;
		if (!this.enabled || !check) return {};
		const lints: PageLint[] = [];
		try {
			for (const sentence of splitSentences(text)) {
				for (const f of this.findingsOf(check, sentence.text)) {
					const lint = this.toUnpacked(text, sentence, f);
					if (!this.ignored().has(lint.context_hash)) lints.push(lint);
				}
			}
		} catch (e) {
			void appendError({
				what: `The Grammar Checker failed: ${e instanceof Error ? e.message : String(e)}`,
				details: { version: __GRAMMAR_VERSION__, textLength: text.length },
			});
			return {};
		}
		return lints.length > 0 ? { [GRAMMAR_RULE]: lints } : {};
	}

	/**
	 * @brief One finding as a card's lint.
	 * @param text The whole text.
	 * @param sentence The sentence it was found in.
	 * @param f The finding, relative to the sentence.
	 * @return The lint, with the checker record.
	 */
	private toUnpacked(text: string, sentence: Sentence, f: Finding): PageLint {
		const start = sentence.start + f.start;
		const end = sentence.start + f.end;
		return {
			span: { start, end },
			message_html: escapeHtml(f.message),
			problem_text: text.slice(start, end),
			lint_kind: 'Grammar' as PageLint['lint_kind'],
			lint_kind_pretty: 'Grammar',
			suggestions: [{ kind: SuggestionKind.Replace, replacement_text: f.replacement }],
			context_hash: `${GRAMMAR_HASH_PREFIX}${hash(`${sentence.text}\u001f${f.rule}\u001f${f.start}\u001f${f.end}\u001f${f.replacement}`)}`,
			source: text,
			severity: 'error',
			checker: { ...GRAMMAR_CHECKER },
			// For the suggestion records (markdown/archive/53-suggestion-metrics-plan.md, step 3).
			rule: f.rule,
			group: f.group,
		};
	}
}
