/**
 * @file spans.ts
 * @brief Keeping underlines on the right words while the writer types (markdown/archive/38-own-code-plan.md).
 *
 * A finding was made for the text as it was when checked. Until the next check, the text may have
 * changed. Draft§erve finds the one stretch that changed (the common start and end are kept):
 * findings before it stay, findings after it move by the change in length, and a finding the change
 * touches is hidden until it's checked again.
 */
import type { PageLint, Span } from './lint';

/** @brief One changed stretch: `[from, oldTo)` in the old text became `[from, newTo)` in the new. */
export type TextChange = { from: number; oldTo: number; newTo: number };

/**
 * @brief The one stretch that differs between two versions of a text.
 * @param before The old text.
 * @param after The new text.
 * @return The change, or null when the texts are the same.
 */
export function changeBetween(before: string, after: string): TextChange | null {
	if (before === after) return null;
	const shorter = Math.min(before.length, after.length);
	let from = 0;
	while (from < shorter && before.charCodeAt(from) === after.charCodeAt(from)) from++;
	let tail = 0;
	while (
		tail < before.length - from &&
		tail < after.length - from &&
		before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
	) {
		tail++;
	}
	return { from, oldTo: before.length - tail, newTo: after.length - tail };
}

/**
 * @brief Where a span is after a change.
 * @param span The span in the old text.
 * @param change The change (null: no change).
 * @return The span in the new text, or null when the change touched it.
 */
export function moveSpan(span: Span, change: TextChange | null): Span | null {
	if (!change || span.end <= change.from) return { start: span.start, end: span.end };
	if (span.start >= change.oldTo) {
		const shift = change.newTo - change.oldTo;
		return { start: span.start + shift, end: span.end + shift };
	}
	return null;
}

/**
 * @brief A finding placed in the field's current text.
 * @param lint The finding, as checked.
 * @param current The text now.
 * @return The finding with its span in `current`, or null when it should be hidden until the next
 * check (the change touched it, or its words aren't there any more).
 */
export function lintForText(lint: PageLint, current: string): PageLint | null {
	if (lint.source === current) return lint;
	const span = moveSpan(lint.span, changeBetween(lint.source, current));
	if (!span || current.slice(span.start, span.end) !== lint.problem_text) return null;
	return { ...lint, span, source: current };
}
