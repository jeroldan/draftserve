/**
 * @file underlines.ts
 * @brief Draws the underlines (markdown/archive/38-own-code-plan.md). Errors get a solid line and
 * suggestions a dashed one, in their category's color (category.ts).
 *
 * Two ways, chosen once:
 * - The browser's own text highlighting (CSS Custom Highlight API), for words in editable elements:
 *   the underline is part of the text, so it moves with it.
 * - Otherwise (form boxes, browsers without it, and automated test browsers): a thin box under each
 *   line, drawn in a layer next to the field.
 */
import { categoryOf, severityOf } from './category';
import { h, Surface, type VNode } from './dom';
import { type FieldNode, underlineParent } from './fields';
import type { Mark } from './marks';

/**
 * @brief Whether the browser's own text highlighting can be used. Not in automated browsers (the
 * tests look for the drawn boxes), and not when the page's root says
 * data-draftserve-disable-css-highlights="true".
 */
export function canHighlightText(): boolean {
	try {
		const root = document.documentElement;
		if (root?.dataset.draftserveDisableCssHighlights === 'true') return false;
		if (navigator.webdriver === true) return false;
		if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
		if (!CSS.supports('selector(::highlight(x))') || typeof Highlight !== 'function' || !CSS.highlights) return false;
		const probe = '__draftserve_probe__';
		CSS.highlights.set(probe, new Highlight());
		const works = CSS.highlights.has(probe);
		CSS.highlights.delete(probe);
		return works;
	} catch {
		return false;
	}
}

/**
 * @brief Whether an element makes `position: fixed` children position against it rather than the
 * window (a transform, filter, containment and the like).
 */
function holdsFixedChildren(el: Element): boolean {
	const s = getComputedStyle(el);
	if (s.transform !== 'none' || s.filter !== 'none' || s.perspective !== 'none') return true;
	if ((s.getPropertyValue('backdrop-filter') || 'none') !== 'none') return true;
	if (/\b(layout|paint|strict|content)\b/.test(s.contain)) return true;
	if (/\b(transform|filter|backdrop-filter|perspective)\b/.test(s.willChange)) return true;
	return s.getPropertyValue('content-visibility') === 'auto';
}

/**
 * @brief Where `position: fixed` places things for an element: the rectangle of the nearest
 * ancestor that holds fixed children, or null for the window.
 */
function fixedOrigin(el: HTMLElement): DOMRect | null {
	for (let a = el.parentElement; a; a = a.parentElement) if (holdsFixedChildren(a)) return a.getBoundingClientRect();
	return null;
}

export class Underlines {
	/** One drawing layer per field, for the drawn boxes. */
	private readonly layers = new Map<FieldNode, Surface>();
	/** The browser's highlights by "<kind>-<severity>", or null when they aren't used. */
	private readonly highlights: Map<string, Highlight> | null = canHighlightText() ? new Map() : null;

	/**
	 * @brief Draws these marks and removes every other underline.
	 * @param marks The marks to show.
	 */
	render(marks: Mark[]): void {
		try {
			for (const highlight of this.highlights?.values() ?? []) highlight.clear();
			const byField = new Map<FieldNode, Mark[]>();
			for (const m of marks) {
				if (m.range && this.highlights) {
					this.highlight(m);
					continue;
				}
				const list = byField.get(m.source);
				if (list) list.push(m);
				else byField.set(m.source, [m]);
			}
			for (const [field, fieldMarks] of byField) this.draw(field, fieldMarks);
			for (const [field, layer] of this.layers) {
				if (!document.contains(field)) {
					layer.remove();
					this.layers.delete(field);
				} else if (!byField.has(field)) {
					layer.render(h('div'));
				}
			}
		} catch (e) {
			console.error("Draft§erve couldn't draw the underlines:", e);
		}
	}

	/** @brief Underlines a mark with the browser's own text highlighting. */
	private highlight(m: Mark): void {
		const severity = severityOf(m.lint);
		const key = `${m.lint.lint_kind}-${severity}`;
		let highlight = this.highlights!.get(key);
		if (!highlight) {
			highlight = new Highlight();
			const name = `draftserve-${key}`;
			CSS.highlights.set(name, highlight);
			this.highlights!.set(key, highlight);
			const styleId = `draftserve-highlight-style-${key}`;
			if (!document.getElementById(styleId)) {
				const style = document.createElement('style');
				style.id = styleId;
				style.textContent = `::highlight(${name}){text-decoration:underline ${categoryOf(m.lint.lint_kind).color} ${severity === 'suggestion' ? 'dashed' : 'solid'} 2px;background-color:transparent}`;
				document.head.appendChild(style);
			}
		}
		highlight.add(m.range!);
	}

	/** @brief Draws a field's marks as thin boxes in the layer next to it. */
	private draw(field: FieldNode, marks: Mark[]): void {
		let layer = this.layers.get(field);
		if (!layer) {
			layer = new Surface(() => underlineParent(field));
			this.layers.set(field, layer);
		}
		const host = layer.element;
		host.id = 'draftserve-highlight-host';
		const origin = fixedOrigin(host);
		if (origin) {
			Object.assign(host.style, {
				position: 'absolute',
				inset: '0',
				top: '0px',
				left: '0px',
				width: '0px',
				height: '0px',
				pointerEvents: 'none',
				contain: 'none',
				transform: 'none',
			});
		} else if (host.hasAttribute('style')) {
			host.removeAttribute('style');
		}
		const dx = origin?.x ?? 0;
		const dy = origin?.y ?? 0;
		const lines: VNode[] = marks.map((m) =>
			h('div', {
				id: 'draftserve-highlight',
				style: {
					position: 'fixed',
					left: '0px',
					top: '0px',
					transform: `translate(${m.x - dx}px, ${m.y - dy}px)`,
					width: `${m.width}px`,
					height: `${m.height}px`,
					pointerEvents: 'none',
					backgroundColor: 'transparent',
					borderBottom: `2px ${severityOf(m.lint) === 'suggestion' ? 'dashed' : 'solid'} ${categoryOf(m.lint.lint_kind).color}`,
				},
			}),
		);
		layer.render(h('div', {}, lines));
	}
}
