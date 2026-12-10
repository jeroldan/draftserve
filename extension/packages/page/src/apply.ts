/**
 * @file apply.ts
 * @brief Putting a fix into the writer's text (markdown/archive/38-own-code-plan.md). Nothing changes
 * without a click (Accept); the change goes through the editor the way typing would, so Ctrl+Z
 * undoes it and the page's own editor keeps its state.
 *
 * - A textarea or input: select the words and type the fix (the browser's insertText command).
 * - A rich editor that handles its own input (code, Slate, CKEditor, Draft): select the words and
 *   send `beforeinput`; if the editor doesn't take it, change the text directly.
 * - Any other editable element: select the words and change the text directly.
 * Then `input` and `change` events tell the page the text changed.
 */
import { editorRoot, isFormField } from './fields';
import type { Span } from './lint';
import { rangeForSpan } from './textRanges';

/**
 * @brief Replaces the text from `span.start` to `span.end` in a field.
 * @param field The field.
 * @param span The words to replace.
 * @param text What to put in their place.
 */
export function replaceText(field: HTMLElement, span: Span, text: string): void {
	try {
		if (isFormField(field)) {
			field.focus();
			field.setSelectionRange(span.start, span.end);
			// Typed, so it's on the browser's undo list. If the command isn't there, set the value.
			if (!document.execCommand('insertText', false, text)) {
				field.setRangeText(text, span.start, span.end, 'end');
				field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
			}
		} else if (editorRoot(field, 'draft')) {
			// This editor reads the selection a moment after it's set.
			const range = select(field, span);
			if (range) setTimeout(() => replaceThroughEditor(field, range, text, 'insertText'), 0);
		} else if (
			editorRoot(field, 'codeMirror') ||
			editorRoot(field, 'slate') ||
			editorRoot(field, 'ckEditor')
		) {
			const range = select(field, span);
			if (range) replaceThroughEditor(field, range, text, 'insertReplacementText');
		} else {
			const range = select(field, span);
			if (range) {
				replaceRange(range, text);
				field.dispatchEvent(new InputEvent('input', { bubbles: true }));
			} else {
				// The words can't be found as nodes: replace the element's whole text.
				const all = field.innerText;
				field.textContent = all.slice(0, span.start) + text + all.slice(span.end);
				field.dispatchEvent(new InputEvent('input', { bubbles: true }));
			}
		}
		field.dispatchEvent(new Event('change', { bubbles: true }));
	} catch (e) {
		console.error("Draft§erve couldn't put the fix into the text:", e);
	}
}

/**
 * @brief Focuses a field and selects a stretch of its text.
 * @return The selected range, or null when it can't be found.
 */
function select(field: HTMLElement, span: Span): Range | null {
	const selection = field.ownerDocument.defaultView?.getSelection();
	if (!selection) return null;
	field.focus();
	const range = rangeForSpan(field, span);
	if (!range) return null;
	selection.removeAllRanges();
	selection.addRange(range);
	return range;
}

/**
 * @brief Offers the change to the editor as `beforeinput`; when it doesn't handle it, changes the
 * text directly. Either way the page gets an `input` event.
 * @param field The editor's field.
 * @param range The selected words.
 * @param text The new words.
 * @param inputType How the change is described to the editor.
 */
function replaceThroughEditor(field: HTMLElement, range: Range, text: string, inputType: string): void {
	const init: InputEventInit = { bubbles: true, cancelable: true, inputType, data: text };
	if ('StaticRange' in window) init.targetRanges = [new StaticRange(range)];
	const before = new InputEvent('beforeinput', init);
	field.dispatchEvent(before);
	if (!before.defaultPrevented) replaceRange(range, text);
	field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data: text }));
}

/**
 * @brief Replaces the text in a range and puts the cursor after it.
 * @param range The words.
 * @param text The new words.
 */
function replaceRange(range: Range, text: string): void {
	const doc = range.startContainer.ownerDocument ?? document;
	const selection = doc.defaultView?.getSelection();
	let caretNode: Node;
	let caretAt: number;
	if (range.startContainer === range.endContainer && range.startContainer.nodeType === Node.TEXT_NODE) {
		const node = range.startContainer as Text;
		const old = node.data;
		node.data = old.slice(0, range.startOffset) + text + old.slice(range.endOffset);
		caretNode = node;
		caretAt = range.startOffset + text.length;
	} else {
		range.deleteContents();
		const node = doc.createTextNode(text);
		range.insertNode(node);
		caretNode = node;
		caretAt = text.length;
	}
	if (selection) {
		const caret = doc.createRange();
		caret.setStart(caretNode, caretAt);
		caret.collapse(true);
		selection.removeAllRanges();
		selection.addRange(caret);
	}
}
