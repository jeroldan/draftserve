/**
 * @file marks.ts
 * @brief A finding's marks on the screen (markdown/archive/38-own-code-plan.md): one rectangle for each line
 * the finding's words cover, with what Accept and Ignore do for it.
 */
import { replaceText } from './apply';
import type { FieldNode } from './fields';
import { isFormField } from './fields';
import { bottomInside, clip, type Rect } from './geometry';
import { type PageLint, type PageSuggestion, replacementFor } from './lint';
import { elementRects, formFieldRects } from './textRanges';

/** @brief One underlined line of a finding. */
export type Mark = Rect & {
	lint: PageLint;
	/** The rule group that found it (spelling, the AI, …). */
	rule: string;
	/** The field it's in. */
	source: FieldNode;
	/** The browser range of the words, in editable elements (for the browser's own highlighting). */
	range?: Range;
	/** Puts a suggestion into the text. */
	applySuggestion: (s: PageSuggestion) => void | Promise<void>;
	/** Ignores the finding (hidden here and in every copy that syncs ignored issues). record: false hides it with
	 * no suggestion record (Flag for review, markdown/archive/54-sentence-errors-and-flag-for-review-plan.md, decision 4). */
	ignoreLint?: (options?: IgnoreOptions) => Promise<void>;
};

/** @brief How a finding is ignored. record: false adds no suggestion record (a flag, not an Ignore). */
export type IgnoreOptions = { record?: boolean };

/** @brief What a finding's marks do when used. */
export type MarkActions = {
	/** Ignore a finding by its hash. */
	ignoreLint?: (hash: string, options?: IgnoreOptions) => Promise<void>;
	/** Told when a suggestion is put in (for the browser's check log). */
	onApply?: (lint: PageLint, s: PageSuggestion) => void;
};

/**
 * @brief The marks for one finding in a field.
 * @param field The field.
 * @param lint The finding, placed in the field's current text.
 * @param rule The rule group that found it.
 * @param actions What Accept and Ignore do.
 * @return One mark per visible line of the finding; none when it can't be placed.
 */
export function marksFor(field: HTMLElement, lint: PageLint, rule: string, actions: MarkActions): Mark[] {
	try {
		const placed = isFormField(field) ? formFieldRects(field, lint.span) : elementRects(field, lint.span);
		if (!placed) return [];
		const source: FieldNode | null = field.tagName ? field : field.parentElement;
		if (!source) return [];
		const range: Range | undefined = 'range' in placed ? (placed.range as Range) : undefined;
		const applySuggestion = (s: PageSuggestion) => {
			replaceText(field, lint.span, replacementFor(s, lint.problem_text));
			actions.onApply?.(lint, s);
		};
		const ignoreLint = actions.ignoreLint ? (options?: IgnoreOptions) => actions.ignoreLint!(lint.context_hash, options) : undefined;
		return placed.lines
			.filter((line) => bottomInside(line, placed.within))
			.map((line) => ({ ...clip(line, placed.within), lint, rule, source, range, applySuggestion, ignoreLint }));
	} catch {
		// The field left the page between the check and the drawing.
		return [];
	}
}
