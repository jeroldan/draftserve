/**
 * @file safeHtml.ts
 * @brief Draws a small piece of HTML (an icon or a checker's message) without innerHTML.
 *
 * Mozilla's add-on check warns about innerHTML ("Unsafe assignment to innerHTML", 2026-12-08). This
 * reads the markup with DOMParser, which runs no scripts and loads nothing, and then builds new
 * elements only for the tags and attributes in ALLOWED. Other tags are left out, but their text stays;
 * script and style tags are dropped with their contents. Event attributes (on…) and links are never
 * copied.
 */

/** @brief The tags that are kept, each with the attributes that are kept (lowercase). */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
	// Checker messages and the badge's busy dots.
	b: [],
	strong: [],
	i: [],
	em: [],
	u: [],
	code: [],
	kbd: [],
	sub: [],
	sup: [],
	br: [],
	p: [],
	span: ['class'],
	// Draft§erve's own SVG icons (icons.ts, draftserveIcon.ts).
	svg: ['xmlns', 'viewbox', 'width', 'height', 'fill', 'style', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'aria-hidden'],
	g: ['fill', 'stroke', 'transform'],
	path: ['d', 'fill', 'fill-rule', 'stroke', 'stroke-width', 'transform'],
	circle: ['cx', 'cy', 'r', 'fill', 'stroke'],
	rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'transform'],
	line: ['x1', 'y1', 'x2', 'y2', 'stroke'],
	polyline: ['points', 'fill', 'stroke'],
	polygon: ['points', 'fill', 'stroke'],
};

/** @brief Tags that are dropped with everything in them. */
const DROPPED = new Set(['script', 'style', 'template', 'iframe', 'object', 'embed', 'noscript']);

/**
 * @brief Builds safe copies of a parsed node's children.
 * @param from The parsed node.
 * @param doc The document the copies are for.
 * @return The copies.
 */
function copyChildren(from: Node, doc: Document): Node[] {
	const out: Node[] = [];
	for (const child of Array.from(from.childNodes)) {
		if (child.nodeType === Node.TEXT_NODE) {
			out.push(doc.createTextNode(child.textContent ?? ''));
			continue;
		}
		if (child.nodeType !== Node.ELEMENT_NODE) continue;
		const source = child as Element;
		const name = source.localName.toLowerCase();
		if (DROPPED.has(name)) continue;
		const allowed = ALLOWED[name];
		if (!allowed) {
			// An unknown tag: keep its text, not the tag.
			out.push(...copyChildren(source, doc));
			continue;
		}
		const copy = doc.createElementNS(source.namespaceURI, source.localName);
		for (const attr of Array.from(source.attributes)) {
			if (allowed.includes(attr.name.toLowerCase())) copy.setAttribute(attr.name, attr.value);
		}
		copy.append(...copyChildren(source, doc));
		out.push(copy);
	}
	return out;
}

/**
 * @brief Replaces an element's contents with a safe copy of some HTML.
 * @param el The element.
 * @param html The markup (an icon or a checker's message), or null for none.
 */
export function setSafeHtml(el: Element, html: string | null | undefined): void {
	try {
		if (html == null || html === '') {
			el.replaceChildren();
			return;
		}
		const parsed = new DOMParser().parseFromString(html, 'text/html');
		el.replaceChildren(...copyChildren(parsed.body, el.ownerDocument));
	} catch (e) {
		// Leave the element empty rather than draw markup that couldn't be checked.
		console.error('Draft§erve: could not draw an icon or a message.', e);
		try {
			el.replaceChildren();
		} catch (inner) {
			console.error('Draft§erve: could not clear the element.', inner);
		}
	}
}
