import type { CheckerRecord, LintKind } from './lint';

/** DraftServe's 5 display categories. Every finding's kind maps onto one of them. */
export type CategoryId = 'spelling' | 'grammar' | 'punctuation' | 'word_choice' | 'clarity';

export type Category = { id: CategoryId; label: string; color: string; action: string };

export const CATEGORIES: Record<CategoryId, Category> = {
	spelling: { id: 'spelling', label: 'Spelling', color: '#d32f2f', action: 'Correct the spelling' },
	grammar: { id: 'grammar', label: 'Grammar', color: '#1e6fd9', action: 'Fix the grammar' },
	punctuation: {
		id: 'punctuation',
		label: 'Punctuation',
		color: '#e07a1f',
		action: 'Fix the punctuation',
	},
	word_choice: { id: 'word_choice', label: 'Word choice', color: '#0f9b8e', action: 'Change the word' },
	clarity: { id: 'clarity', label: 'Clarity', color: '#8e44ad', action: 'Improve clarity' },
};

export const CATEGORY_ORDER: CategoryId[] = [
	'spelling',
	'grammar',
	'punctuation',
	'word_choice',
	'clarity',
];

const CATEGORY_OF_KIND: Record<LintKind, CategoryId> = {
	Spelling: 'spelling',
	Typo: 'spelling',
	Grammar: 'grammar',
	Agreement: 'grammar',
	WordOrder: 'grammar',
	BoundaryError: 'grammar',
	Punctuation: 'punctuation',
	Capitalization: 'punctuation',
	Formatting: 'punctuation',
	WordChoice: 'word_choice',
	Usage: 'word_choice',
	Malapropism: 'word_choice',
	Eggcorn: 'word_choice',
	Nonstandard: 'word_choice',
	Regionalism: 'word_choice',
	Style: 'clarity',
	Readability: 'clarity',
	Redundancy: 'clarity',
	// Repetition is a repeated word ("the the"): a real error, not style.
	Repetition: 'grammar',
	Enhancement: 'clarity',
	// Miscellaneous covers things like "a apple" -> "an": grammar, not style.
	Miscellaneous: 'grammar',
};

export function categoryOf(kind: string): Category {
	return CATEGORIES[CATEGORY_OF_KIND[kind as LintKind] ?? 'clarity'];
}

/** The lint group name the DraftServe background script uses for AI lints. */
export const AI_RULE = 'DraftServeAI';

export function isAiRule(rule: string): boolean {
	return rule === AI_RULE;
}

/** The lint group name for DraftServe's own small rules (e.g. a missing space after a period). */
export const DRAFTSERVE_RULE = 'DraftServeRules';

export type Severity = 'error' | 'suggestion';

/** Error or suggestion. The checkers say so explicitly; when one doesn't, the clarity/style kinds
 * are suggestions and everything else is an error. */
export function severityOf(lint: { severity?: Severity; lint_kind: string }): Severity {
	if (lint.severity) return lint.severity;
	return categoryOf(lint.lint_kind).id === 'clarity' ? 'suggestion' : 'error';
}

/** The lint group name for spelling findings (Draft§erve Desktop's Hunspell and SymSpell,
 * markdown/archive/20-central-checking-plan.md). */
export const SPELLING_RULE = 'DraftServeSpelling';

/** The lint group name for the Grammar Checker's findings (the Rust engine;
 * markdown/archive/37-checker-identity-and-model-list-plan.md). Switched on since markdown/archive/51-rust-engine-plan.md, step 5. */
export const GRAMMAR_RULE = 'DraftServeGrammar';

/** Who found an issue, as a flag records it ("TypeScript checker" was the Grammar Checker's name before 0.14.3). */
export type FindingSource = 'AI' | 'Instant' | 'Grammar Checker';

/** Who found the issue, as recorded with a flagged finding: the AI, the Grammar Checker, or
 * spelling. Spelling is recorded as "Instant", the name the instant check used before 0.11.0.
 * (Flags from the grammar model, removed in 0.12.1, were recorded as "Model".) */
export function sourceOf(rule: string): FindingSource {
	if (rule === AI_RULE) return 'AI';
	if (rule === GRAMMAR_RULE) return 'Grammar Checker';
	return 'Instant';
}

/** Who found the issue, for the tag on cards. */
export function sourceLabel(rule: string): 'AI' | 'Spelling' | 'Grammar Checker' {
	const source = sourceOf(rule);
	return source === 'Instant' ? 'Spelling' : source;
}

/** @brief The Grammar Checker's name, as findings and Settings show it (markdown/archive/46-grammar-checker-rules-and-moby-plan.md, stage D). */
export const GRAMMAR_CHECKER_NAME = 'Grammar Checker';

/** @brief What a record says when the AI didn't name its model (as Draft§erve Desktop writes it). */
export const UNKNOWN_MODEL = 'Unknown: see error log.';

/**
 * @brief Which checker made a finding, as the cards and the Flagged lists show it: "Grammar Checker with AI:
 * service / model" for the AI, "Grammar Checker version" for the Grammar Checker. Records saved before
 * 0.14.3 as { checker: 'typescript' } (its old name) are shown as the Grammar Checker too.
 * @param checker The finding's checker record.
 * @return The label, or '' when there's no record (flags saved before 0.12.17).
 */
export function checkerLabel(checker: CheckerRecord | undefined): string {
	try {
		if (!checker || typeof checker !== 'object') return '';
		if (checker.checker === 'ai') return `${GRAMMAR_CHECKER_NAME} with AI: ${checker.service || 'AI'} / ${checker.model || UNKNOWN_MODEL}`;
		return `${GRAMMAR_CHECKER_NAME} ${checker.version || UNKNOWN_MODEL}`;
	} catch (e) {
		console.error("Draft§erve couldn't read a finding's checker record:", e);
		return '';
	}
}

/**
 * @brief Who found an issue, for the tag on its card: the checker record's label when the finding has one,
 * otherwise "AI", "Spelling" or "Grammar Checker" from its rule group.
 * @param rule The finding's rule group.
 * @param checker The finding's checker record, if any.
 */
export function findingTag(rule: string, checker: CheckerRecord | undefined): string {
	return checkerLabel(checker) || sourceLabel(rule);
}

/**
 * @brief The short name of the checker, for the Tips Panel and the issues panel
 * (markdown/archive/49-tips-panel-label-plan.md): "Grammar Checker with AI" for the AI, without the service and model.
 * Other findings get the same text as findingTag(). The Flagged lists keep the full label.
 * @param rule The finding's rule group.
 * @param checker The finding's checker record, if any.
 * @return The short name.
 */
export function shortFindingTag(rule: string, checker: CheckerRecord | undefined): string {
	try {
		if (checker && typeof checker === 'object' && checker.checker === 'ai') return `${GRAMMAR_CHECKER_NAME} with AI`;
		return findingTag(rule, checker);
	} catch (e) {
		console.error("Draft§erve couldn't make a finding's checker name:", e);
		return sourceLabel(rule);
	}
}

/**
 * @brief The tooltip for the short checker name: "AI model: <model>" for the AI, otherwise
 * "Found by <label>".
 * @param rule The finding's rule group.
 * @param checker The finding's checker record, if any.
 * @return The tooltip text.
 */
export function findingTagTitle(rule: string, checker: CheckerRecord | undefined): string {
	try {
		if (checker && typeof checker === 'object' && checker.checker === 'ai') return `AI model: ${checker.model || UNKNOWN_MODEL}`;
		return `Found by ${findingTag(rule, checker)}`;
	} catch (e) {
		console.error("Draft§erve couldn't make a finding's checker tooltip:", e);
		return '';
	}
}
