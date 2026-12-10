/**
 * @file dom.ts
 * @brief Draft§erve's small DOM builder (markdown/archive/38-own-code-plan.md): describe what an element
 * should look like with h(), and Surface draws it, changing only what differs from the last
 * drawing. Changing only the differences keeps focus, the cursor and typed text in place while the
 * card and the panel are redrawn many times a second.
 *
 * Props: `className`, `id`, `title`, `type`, `href` and other element properties are set as
 * properties; `style` is an object of CSS properties; `attributes` an object of HTML attributes;
 * `html` is markup (an icon or a checker's message), drawn by setSafeHtml (safeHtml.ts) only when it
 * changes, never with innerHTML; `on…` functions are event handlers; `key` is ignored.
 * A prop whose value is a Hook object is called after the element is drawn (`hook`) and when it is
 * replaced or removed (`unhook`).
 */

import { setSafeHtml } from './safeHtml';

/** @brief Something to run on an element after it is drawn, and to undo when it goes. */
export interface Hook {
	/**
	 * @param node The element.
	 * @param name The prop's name.
	 * @param previous The prop's previous value.
	 */
	hook(node: HTMLElement, name: string, previous: unknown): void;
	/**
	 * @param node The element.
	 * @param name The prop's name.
	 * @param next The prop's next value (undefined when the element is removed).
	 */
	unhook?(node: HTMLElement, name: string, next: unknown): void;
}

/** @brief An element's props: properties, `style`, `attributes`, handlers and hooks. */
export type Props = Record<string, unknown>;

/** @brief A described element. */
export type VElement = { tag: string; props: Props; children: VNode[] };

/** @brief A described element or a piece of text. */
export type VNode = VElement | string;

/** @brief What h() takes as children. */
export type Child = VNode | null | undefined | false | Child[];

/**
 * @brief Describes an element.
 * @param tag The tag name.
 * @param props Its props.
 * @param children Its children: elements, text, or lists of them; empty values are left out.
 * @return The description.
 */
export function h(tag: string, props: Props = {}, children: Child = []): VNode {
	const flat: VNode[] = [];
	const add = (c: Child) => {
		if (c == null || c === false) return;
		if (Array.isArray(c)) c.forEach(add);
		else flat.push(c);
	};
	add(children);
	return { tag, props, children: flat };
}

/** @brief Whether a value is a Hook. */
function isHook(v: unknown): v is Hook {
	return typeof v === 'object' && v != null && typeof (v as Hook).hook === 'function';
}

/**
 * @brief Sets one prop on an element.
 * @param el The element.
 * @param name The prop's name.
 * @param next Its new value (undefined: remove it).
 * @param prev Its old value.
 */
function setProp(el: HTMLElement, name: string, next: unknown, prev: unknown): void {
	if (name === 'key') return;
	if (isHook(prev) && prev !== next) prev.unhook?.(el, name, next);
	if (isHook(next)) {
		if (next !== prev) next.hook(el, name, prev);
		return;
	}
	if (name === 'style') {
		const before = (prev ?? {}) as Record<string, string>;
		const after = (next ?? {}) as Record<string, string>;
		for (const k of Object.keys(before)) if (!(k in after)) (el.style as unknown as Record<string, string>)[k] = '';
		for (const [k, v] of Object.entries(after)) {
			if (before[k] !== v) (el.style as unknown as Record<string, string>)[k] = v;
		}
		return;
	}
	if (name === 'attributes') {
		const before = (prev ?? {}) as Record<string, string>;
		const after = (next ?? {}) as Record<string, string>;
		for (const k of Object.keys(before)) if (!(k in after)) el.removeAttribute(k);
		for (const [k, v] of Object.entries(after)) if (before[k] !== v) el.setAttribute(k, String(v));
		return;
	}
	if (name === 'html') {
		if (next !== prev) setSafeHtml(el, next == null ? null : String(next));
		return;
	}
	if (name.startsWith('on')) {
		(el as unknown as Record<string, unknown>)[name] = typeof next === 'function' ? next : null;
		return;
	}
	if (next === prev) return;
	(el as unknown as Record<string, unknown>)[name] = next ?? (name === 'className' ? '' : null);
}

/**
 * @brief Makes a described node.
 * @param v The description.
 * @return The node, with its hooks run.
 */
export function create(v: VNode): Node {
	if (typeof v === 'string') return document.createTextNode(v);
	const el = document.createElement(v.tag);
	// A select's value can only be set once its options are in, so `value` comes after the children.
	for (const [k, val] of Object.entries(v.props)) if (!isHook(val) && k !== 'value') setProp(el, k, val, undefined);
	for (const c of v.children) el.appendChild(create(c));
	if ('value' in v.props) setProp(el, 'value', v.props.value, undefined);
	for (const [k, val] of Object.entries(v.props)) if (isHook(val)) val.hook(el, k, undefined);
	return el;
}

/**
 * @brief Runs the unhooks of a node about to be removed, and of everything in it.
 * @param node The node.
 * @param v Its description.
 */
function unhookAll(node: Node, v: VNode): void {
	if (typeof v === 'string') return;
	for (const [k, val] of Object.entries(v.props)) if (isHook(val)) val.unhook?.(node as HTMLElement, k, undefined);
	v.children.forEach((c, i) => {
		const child = node.childNodes[i];
		if (child) unhookAll(child, c);
	});
}

/**
 * @brief Changes a drawn node to match a new description.
 * @param node The drawn node.
 * @param prev What it was drawn from.
 * @param next What it should look like.
 * @return The node now drawn (a new one when the old couldn't be changed).
 */
export function patch(node: Node, prev: VNode, next: VNode): Node {
	if (typeof prev === 'string' && typeof next === 'string') {
		if (prev !== next) node.nodeValue = next;
		return node;
	}
	if (typeof prev === 'string' || typeof next === 'string' || prev.tag !== next.tag) {
		unhookAll(node, prev);
		const fresh = create(next);
		node.parentNode?.replaceChild(fresh, node);
		return fresh;
	}
	const el = node as HTMLElement;
	for (const k of Object.keys(prev.props)) if (!(k in next.props)) setProp(el, k, undefined, prev.props[k]);
	for (const [k, val] of Object.entries(next.props)) if (k !== 'value') setProp(el, k, val, prev.props[k]);
	const common = Math.min(prev.children.length, next.children.length);
	for (let i = 0; i < common; i++) {
		const child = el.childNodes[i];
		if (child) patch(child, prev.children[i], next.children[i]);
		else el.appendChild(create(next.children[i]));
	}
	for (let i = prev.children.length - 1; i >= common; i--) {
		const child = el.childNodes[i];
		if (!child) continue;
		unhookAll(child, prev.children[i]);
		child.remove();
	}
	for (let i = common; i < next.children.length; i++) el.appendChild(create(next.children[i]));
	if ('value' in next.props) setProp(el, 'value', next.props.value, prev.props.value);
	return el;
}

/**
 * @brief Draws a description into an element of the page itself (Settings and the toolbar panel),
 * and returns a function that redraws it, changing only what differs.
 * @param target The element to draw into (its contents are replaced).
 * @param view What to draw, read again at each redraw.
 * @return Redraws.
 */
export function mount(target: HTMLElement, view: () => VNode): () => void {
	let drawn = view();
	let node = create(drawn);
	target.replaceChildren(node);
	return () => {
		try {
			const next = view();
			node = patch(node, drawn, next);
			drawn = next;
		} catch (e) {
			console.error('Draft§erve could not redraw the page:', e);
		}
	};
}

/**
 * @brief Where the badge, panel and card go. An open modal dialog makes the rest of the page
 * unclickable, so while one is open they go inside it: the one holding the focus, else the last
 * one opened (2026-10-21: the badge on a field in a modal dialog couldn't be clicked).
 * @return The element to attach to.
 */
export function topLayerParent(): Node {
	const modals = [...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal'));
	if (modals.length === 0) return document.body;
	const focused = document.activeElement;
	return modals.find((d) => focused != null && d.contains(focused)) ?? modals[modals.length - 1];
}

/**
 * @brief A place on the page Draft§erve draws in: a `draftserve-render-box` element with an open
 * shadow root, so the page's styles don't reach what's drawn and its own don't leak out.
 */
export class Surface {
	private readonly where: () => Node;
	private readonly host: HTMLElement;
	private root: Node | null = null;
	private drawn: VNode | null = null;

	/** @param parent Where to attach: a node, or a function that says where each time it draws. */
	constructor(parent: Node | (() => Node)) {
		this.where = typeof parent === 'function' ? parent : () => parent;
		this.host = document.createElement('draftserve-render-box');
		this.where().appendChild(this.host);
	}

	/**
	 * @brief Draws `v`, changing only what differs from the last drawing.
	 * @param v What to draw.
	 */
	render(v: VNode): void {
		try {
			const parent = this.where();
			// Editors sometimes remove nodes they didn't make; a host moved or put back is fine.
			if (!this.host.isConnected || this.host.parentNode !== parent) parent.appendChild(this.host);
			if (this.root == null || this.drawn == null) {
				const shadow = this.host.shadowRoot ?? this.host.attachShadow({ mode: 'open' });
				shadow.replaceChildren();
				this.root = create(v);
				shadow.appendChild(this.root);
			} else {
				this.root = patch(this.root, this.drawn, v);
			}
			this.drawn = v;
		} catch (e) {
			console.error('Draft§erve could not draw on this page:', e);
		}
	}

	/** @brief Removes everything drawn, and the host. */
	remove(): void {
		try {
			if (this.root && this.drawn) unhookAll(this.root, this.drawn);
			this.host.remove();
		} catch (e) {
			console.error('Draft§erve could not remove what it drew:', e);
		}
		this.root = null;
		this.drawn = null;
	}

	/** @brief The host element (for popover and positioning). */
	get element(): HTMLElement {
		return this.host;
	}
}
