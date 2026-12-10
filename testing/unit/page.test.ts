/**
 * @file page.test.ts
 * @brief Checks the parts of Draft§erve's page code that don't need a browser page
 * (markdown/archive/38-own-code-plan.md): keeping findings on the right words while the writer types,
 * applying a fix to text, rectangles, the DOM builder's descriptions, the Flagged list's checker
 * label, and the dictionary box's words. What needs a page (placing underlines, the card's timing,
 * putting fixes into editors) is checked by the browser tests.
 */
import { describe, expect, test } from 'vitest';
import { applySuggestion, h, type PageLint, replacementFor, SuggestionKind } from 'draftserve-page';
import { bottomInside, clip, contains, overlaps } from '../../extension/packages/page/src/geometry';
import { changeBetween, lintForText, moveSpan } from '../../extension/packages/page/src/spans';
import { wordsFromText } from '../../extension/packages/plugin/src/options/sections/general';

/**
 * @brief A finding on `problem` in `source`.
 * @param source The text.
 * @param problem The words; the first place they appear.
 */
function lintOn(source: string, problem: string): PageLint {
	const start = source.indexOf(problem);
	return {
		span: { start, end: start + problem.length },
		message_html: 'Fix it.',
		problem_text: problem,
		lint_kind: 'Grammar',
		lint_kind_pretty: 'Grammar',
		suggestions: [{ kind: SuggestionKind.Replace, replacement_text: 'fixed' }],
		context_hash: 'ai:test',
		source,
	};
}

describe('Following the writer’s edits', () => {
	test('finds the one changed stretch', () => {
		expect(changeBetween('I has a car.', 'I has a red car.')).toEqual({ from: 8, oldTo: 8, newTo: 12 });
		expect(changeBetween('same', 'same')).toBeNull();
	});

	test('keeps a finding before the change and moves one after it', () => {
		const change = changeBetween('Their going. Its late.', 'Their going now. Its late.');
		expect(moveSpan({ start: 0, end: 5 }, change)).toEqual({ start: 0, end: 5 });
		expect(moveSpan({ start: 13, end: 16 }, change)).toEqual({ start: 17, end: 20 });
	});

	test('hides a finding the change touched', () => {
		const lint = lintOn('He go home.', 'go');
		// The edit changes a letter inside "go".
		expect(lintForText(lint, 'He gx home.')).toBeNull();
		// Typing right after the word leaves it alone: "go" is still there.
		expect(lintForText(lint, 'He goes home.')?.span).toEqual({ start: 3, end: 5 });
	});

	test('places a finding in the new text when its words are still there', () => {
		const lint = lintOn('He go home.', 'go');
		const moved = lintForText(lint, 'Then he go home.'.replace('Then he', 'He'));
		expect(moved?.span).toEqual({ start: 3, end: 5 });
		const shifted = lintForText(lintOn('Ok. He go home.', 'go'), 'Okay. He go home.');
		expect(shifted?.span).toEqual({ start: 9, end: 11 });
		expect(shifted?.source).toBe('Okay. He go home.');
	});
});

describe('Applying a fix', () => {
	const span = { start: 2, end: 4 };
	test('replaces, removes and inserts after', () => {
		expect(applySuggestion('I go home', span, { kind: SuggestionKind.Replace, replacement_text: 'went' })).toBe('I went home');
		expect(applySuggestion('I go home', span, { kind: SuggestionKind.Remove, replacement_text: '' })).toBe('I  home');
		expect(applySuggestion('I go home', span, { kind: SuggestionKind.InsertAfter, replacement_text: 'es' })).toBe('I goes home');
	});

	test('says what text a fix puts in', () => {
		expect(replacementFor({ kind: SuggestionKind.InsertAfter, replacement_text: ',' }, 'However')).toBe('However,');
		expect(replacementFor({ kind: SuggestionKind.Remove, replacement_text: '' }, 'the')).toBe('');
	});
});

describe('Rectangles', () => {
	const box = { x: 0, y: 0, width: 100, height: 20 };
	test('points, overlaps and clipping', () => {
		expect(contains(box, 100, 20)).toBe(true);
		expect(contains(box, 101, 10)).toBe(false);
		expect(overlaps(box, { x: 100, y: 0, width: 10, height: 10 })).toBe(false);
		expect(overlaps(box, { x: 99, y: 0, width: 10, height: 10 })).toBe(true);
		expect(clip({ x: 90, y: 10, width: 30, height: 30 }, box)).toEqual({ x: 90, y: 10, width: 10, height: 10 });
	});

	test('an underline counts only when its bottom edge is inside the box', () => {
		expect(bottomInside({ x: 10, y: 0, width: 20, height: 18 }, box)).toBe(true);
		expect(bottomInside({ x: 10, y: 10, width: 20, height: 18 }, box)).toBe(false);
	});
});

describe('The DOM builder', () => {
	test('flattens children and leaves out empty ones', () => {
		const v = h('div', { className: 'x' }, ['a', null, false, [h('b', {}, 'c'), undefined]]);
		expect(v).toEqual({ tag: 'div', props: { className: 'x' }, children: ['a', { tag: 'b', props: {}, children: ['c'] }] });
	});
});

describe('The dictionary box', () => {
	test('one word per line, blank lines and spaces dropped', () => {
		expect(wordsFromText(' Atømiq \n\nDraft§erve\n  ')).toEqual(['Atømiq', 'Draft§erve']);
	});
});
