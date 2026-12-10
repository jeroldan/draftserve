/**
 * @file textRanges.ts
 * @brief Where a stretch of a field's text is on the screen (markdown/archive/38-own-code-plan.md).
 *
 * In an editable element the browser can measure a Range directly. A textarea or input doesn't
 * expose its text's layout, so Draft§erve lays the same text out in an invisible copy of the box
 * (a "mirror": same size, place, font and padding) and measures there.
 */
import { leafNodes } from './fields';
import { overlaps, type Rect, toRect } from './geometry';
import type { Span } from './lint';

/**
 * @brief A Range over the text from `span.start` to `span.end` in an element, counting as the
 * element's on-screen text does: a <br> is one line break.
 * @param root The element.
 * @param span The stretch, in the element's text.
 * @return The range, or null when the text is shorter than the span.
 */
export function rangeForSpan(root: Node, span: Span): Range | null {
	const range = document.createRange();
	let at = 0;
	let started = false;
	for (const leaf of leafNodes(root)) {
		if (leaf.nodeName === 'BR') {
			at += 1;
			continue;
		}
		const length = leaf.textContent?.length ?? 0;
		if (!started && at + length > span.start) {
			range.setStart(leaf, span.start - at);
			started = true;
		}
		if (started && at + length >= span.end) {
			range.setEnd(leaf, span.end - at);
			return range;
		}
		at += length;
	}
	return null;
}

/** @brief The CSS properties that decide how text is laid out in a box. */
const LAYOUT = [
	'fontFamily',
	'fontSize',
	'fontWeight',
	'fontStyle',
	'letterSpacing',
	'wordSpacing',
	'lineHeight',
	'textTransform',
	'textIndent',
	'tabSize',
	'paddingTop',
	'paddingRight',
	'paddingBottom',
	'paddingLeft',
	'borderTopWidth',
	'borderRightWidth',
	'borderBottomWidth',
	'borderLeftWidth',
	'borderTopStyle',
	'borderRightStyle',
	'borderBottomStyle',
	'borderLeftStyle',
] as const;

/** @brief Each form box's mirror, made once and kept up to date. */
const mirrors = new WeakMap<HTMLTextAreaElement | HTMLInputElement, { box: HTMLDivElement; text: Text }>();

/**
 * @brief The mirror of a form box, with its current text, size, place and scroll.
 * @param field The textarea or input.
 * @return The mirror's element and text node.
 */
function mirrorOf(field: HTMLTextAreaElement | HTMLInputElement): { box: HTMLDivElement; text: Text } {
	let m = mirrors.get(field);
	if (!m || !m.box.isConnected) {
		m?.box.remove();
		const box = document.createElement('div');
		box.className = 'draftserve-textfield-mirror';
		const text = document.createTextNode('');
		box.appendChild(text);
		document.body.appendChild(box);
		m = { box, text };
		mirrors.set(field, m);
	}
	const style = getComputedStyle(field);
	const s = m.box.style as unknown as Record<string, string>;
	for (const p of LAYOUT) s[p] = (style as unknown as Record<string, string>)[p];
	const textarea = field instanceof HTMLTextAreaElement;
	const r = field.getBoundingClientRect();
	Object.assign(m.box.style, {
		position: 'absolute',
		visibility: 'hidden',
		pointerEvents: 'none',
		boxSizing: 'border-box',
		borderColor: 'transparent',
		overflow: textarea ? 'auto' : 'hidden',
		whiteSpace: textarea ? 'pre-wrap' : 'pre',
		overflowWrap: 'break-word',
		top: `${r.top + window.scrollY}px`,
		left: `${r.left + window.scrollX}px`,
		width: `${r.width}px`,
		height: `${r.height}px`,
	});
	if (m.text.nodeValue !== field.value) m.text.nodeValue = field.value;
	m.box.scrollTop = field.scrollTop;
	m.box.scrollLeft = field.scrollLeft;
	return m;
}

/**
 * @brief Removes the mirror of a form box that left the page.
 * @param field The textarea or input.
 */
export function dropMirror(field: HTMLTextAreaElement | HTMLInputElement): void {
	mirrors.get(field)?.box.remove();
	mirrors.delete(field);
}

/** @brief Where a stretch of text is: one rectangle per line it covers, and the visible box it's in. */
export type SpanRects = { lines: Rect[]; within: Rect };

/**
 * @brief Where a stretch of a form box's text is drawn.
 * @param field The textarea or input.
 * @param span The stretch, in its value.
 * @return The rectangles of the lines it covers that show in the box, and the box itself.
 */
export function formFieldRects(field: HTMLTextAreaElement | HTMLInputElement, span: Span): SpanRects {
	const { box, text } = mirrorOf(field);
	const length = text.nodeValue?.length ?? 0;
	const range = document.createRange();
	range.setStart(text, Math.min(span.start, length));
	range.setEnd(text, Math.min(span.end, length));
	const fieldRect = toRect(field.getBoundingClientRect());
	const lines = [...range.getClientRects()].map(toRect).filter((r) => overlaps(r, fieldRect));
	if (!document.contains(field)) dropMirror(field);
	return { lines, within: toRect(box.getBoundingClientRect()) };
}

/**
 * @brief Where a stretch of an editable element's text is drawn.
 * @param root The element.
 * @param span The stretch, in its text.
 * @return The rectangles and the range (for the browser's own highlighting), or null when the text
 * doesn't reach that far.
 */
export function elementRects(root: Node, span: Span): (SpanRects & { range: Range }) | null {
	const range = rangeForSpan(root, span);
	if (!range) return null;
	return { lines: [...range.getClientRects()].map(toRect), within: toRect(range.getBoundingClientRect()), range };
}
