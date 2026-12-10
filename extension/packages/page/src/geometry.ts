/**
 * @file geometry.ts
 * @brief Rectangles on the screen (markdown/archive/38-own-code-plan.md): where underlines are drawn and
 * where the mouse is, in window coordinates (CSS pixels).
 */

/** @brief A rectangle in window coordinates. */
export type Rect = { x: number; y: number; width: number; height: number };

/**
 * @brief A Rect from a browser rectangle.
 * @param r The browser's rectangle.
 * @return The same rectangle as a plain Rect.
 */
export function toRect(r: DOMRect | Rect): Rect {
	return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/**
 * @brief Whether a point lies in a rectangle (edges included).
 * @param x The point's x.
 * @param y The point's y.
 * @param r The rectangle.
 */
export function contains(r: Rect, x: number, y: number): boolean {
	return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
}

/**
 * @brief Whether two rectangles overlap (touching edges don't count).
 */
export function overlaps(a: Rect, b: Rect): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * @brief Whether any part of a rectangle is in the window. Any overlap counts, so a field taller
 * than the window, scrolled a little, is still on screen.
 */
export function onScreen(r: Rect): boolean {
	return r.x <= window.innerWidth && r.x + r.width >= 0 && r.y <= window.innerHeight && r.y + r.height >= 0;
}

/**
 * @brief The part of `inner` inside `outer`.
 * @return The clipped rectangle; zero size when they don't meet.
 */
export function clip(inner: Rect, outer: Rect): Rect {
	const x = Math.max(inner.x, outer.x);
	const y = Math.max(inner.y, outer.y);
	const right = Math.min(inner.x + inner.width, outer.x + outer.width);
	const bottom = Math.min(inner.y + inner.height, outer.y + outer.height);
	return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

/**
 * @brief How far a corner can be outside a rectangle and still count as inside, in CSS pixels
 * (markdown/archive/57-ai-markup-flicker-warning-plan.md, step 57c). For an editable element, `within` is the outer rectangle of
 * the finding's own lines (textRanges.ts, elementRects). When the scroll position has parts of a pixel,
 * rounding can put a line's corner a very small distance outside it; with no tolerance, every line of a
 * multi-line finding was then dropped, and the finding went away and came back while the box scrolled.
 */
export const EDGE_TOLERANCE_PX = 0.5;

/**
 * @brief Whether the bottom edge of `inner` (where an underline is drawn) lies inside `outer`, with
 * EDGE_TOLERANCE_PX of tolerance on each side.
 */
export function bottomInside(inner: Rect, outer: Rect): boolean {
	const t = EDGE_TOLERANCE_PX;
	const grown = { x: outer.x - t, y: outer.y - t, width: outer.width + 2 * t, height: outer.height + 2 * t };
	const bottom = inner.y + inner.height;
	return contains(grown, inner.x, bottom) && contains(grown, inner.x + inner.width, bottom);
}
