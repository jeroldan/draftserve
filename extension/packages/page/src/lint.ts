/**
 * @file lint.ts
 * @brief Draft§erve's findings as the page draws them (markdown/archive/20-central-checking-plan.md,
 * markdown/archive/38-own-code-plan.md): where each one is, what it says, and how to fix it.
 */

/** A place in the text: string positions, as JavaScript counts them. */
export type Span = { start: number; end: number };

/** What a suggestion does to the text it's for. */
export enum SuggestionKind {
	Replace = 0,
	Remove = 1,
	InsertAfter = 2,
}

/** The kinds of finding. Draft§erve Desktop's checkers use Spelling, Grammar, Punctuation and
 * Capitalization; the others are kept for the colors and categories that name them. */
export type LintKind =
	| 'Agreement'
	| 'BoundaryError'
	| 'Capitalization'
	| 'Eggcorn'
	| 'Enhancement'
	| 'Formatting'
	| 'Grammar'
	| 'Malapropism'
	| 'Miscellaneous'
	| 'Nonstandard'
	| 'Punctuation'
	| 'Readability'
	| 'Redundancy'
	| 'Regionalism'
	| 'Repetition'
	| 'Spelling'
	| 'Style'
	| 'Typo'
	| 'Usage'
	| 'WordChoice'
	| 'WordOrder';

/** How a text box's text should be read. */
export type LintOptions = { language?: 'plaintext' | 'markdown' };

/** @brief Which checker made a finding (markdown/archive/37-checker-identity-and-model-list-plan.md), saved
 * with a flag so Settings → Flagged shows it: the AI's service and model, or the Grammar Checker's name and
 * version. Records saved before 0.14.3 name the Grammar Checker by its old name, 'typescript'
 * (markdown/archive/46-grammar-checker-rules-and-moby-plan.md, stage D); they're still read. */
export type CheckerRecord =
	| { checker: 'ai'; service: string; model: string }
	| { checker: 'grammar'; name: string; version: string }
	| { checker: 'typescript'; name: string; version: string };

/** @brief One way to fix a finding. */
export type PageSuggestion = {
	kind: SuggestionKind;
	/** The text to put in; empty when the kind needs none. */
	replacement_text: string;
};

/** @brief One finding in a text box's text. */
export type PageLint = {
	/** Where it is in `source`. */
	span: Span;
	/** Why it's a problem, as HTML (the checkers' messages, escaped). */
	message_html: string;
	/** The words it covers. */
	problem_text: string;
	lint_kind: LintKind;
	/** The kind, for people. */
	lint_kind_pretty: string;
	suggestions: PageSuggestion[];
	/** Its id for Ignore: the same finding in the same sentence has the same hash. */
	context_hash: string;
	/** The whole text it was found in. */
	source: string;
	/** "error" (must fix) or "suggestion" (optional, a style convention). Missing means error.
	 * See severityOf() in category.ts. */
	severity?: 'error' | 'suggestion';
	/** A short grammar term to search for ("See rule reference"). See lookup.ts. */
	topic?: string;
	/** Which checker made it, when known. */
	checker?: CheckerRecord;
	/** The AI's own confidence, 0-100, when the AI made it or agrees (markdown/archive/53-suggestion-metrics-plan.md). */
	confidence?: number;
	/** The Grammar Checker rule that made it (markdown/archive/53-suggestion-metrics-plan.md, step 3). */
	rule?: string;
	/** The rule's group, for example "Confused words". */
	group?: string;
	/** True when the AI marked the same words as this rule finding. */
	aiAgrees?: boolean;
	/** The AI's fix, when the AI agrees. */
	aiFix?: string;
	/** True when the AI's fix is the same as the rule's fix. */
	sameFix?: boolean;
	/** The AI's own error or suggestion kind, when the AI agrees. */
	aiKind?: 'error' | 'suggestion';
	/** The rule's level from your responses: "strong", "worth" or "style"; missing while it collects data
	 * (markdown/archive/53-suggestion-metrics-plan.md, step 6). */
	level?: string;
};

/** @brief Findings by rule group (spelling, the AI, the Grammar Checker). */
export type PageLintGroups = Record<string, PageLint[]>;

/**
 * @brief The text after applying a suggestion to the span.
 * @param text The whole text.
 * @param span The finding's place.
 * @param s The suggestion.
 * @return The new text.
 */
export function applySuggestion(text: string, span: Span, s: PageSuggestion): string {
	const before = text.slice(0, span.start);
	const after = text.slice(span.end);
	switch (s.kind) {
		case SuggestionKind.Remove:
			return before + after;
		case SuggestionKind.InsertAfter:
			return text.slice(0, span.end) + s.replacement_text + after;
		default:
			return before + s.replacement_text + after;
	}
}

/**
 * @brief The text a suggestion puts in place of the span.
 * @param s The suggestion.
 * @param problem The words the finding covers.
 * @return The replacement text.
 */
export function replacementFor(s: PageSuggestion, problem: string): string {
	switch (s.kind) {
		case SuggestionKind.Remove:
			return '';
		case SuggestionKind.InsertAfter:
			return problem + s.replacement_text;
		default:
			return s.replacement_text;
	}
}
