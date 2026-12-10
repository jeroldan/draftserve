/**
 * @file fields.ts
 * @brief Text boxes on the page (markdown/archive/38-own-code-plan.md): which nodes hold the text, whether
 * a box is visible, which kind of editor it belongs to, and what text it holds.
 */
import { onScreen, toRect } from './geometry';
import type { LintOptions } from './lint';

/** @brief A node whose text Draft§erve checks: an element, or a text node in a rich editor. */
export type FieldNode = HTMLElement | Text;

/**
 * @brief Whether a node is a plain form box: a textarea or a one-line input.
 */
export function isFormField(node: unknown): node is HTMLTextAreaElement | HTMLInputElement {
	return node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement;
}

/**
 * @brief The nodes at the ends of a node's tree (text nodes, and elements with nothing inside such
 * as <br>), in document order. A node with no children is its own only leaf.
 * @param node The node to look in.
 * @return Its leaves.
 */
export function leafNodes(node: Node): Node[] {
	if (!node.firstChild) return [node];
	const leaves: Node[] = [];
	const walker = document.createTreeWalker(node, NodeFilter.SHOW_ALL);
	for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.firstChild) leaves.push(n);
	return leaves;
}

/**
 * @brief The nearest element at or above `leaf`, up to `root`, laid out as a block: a paragraph
 * in a rich editor. Each one is checked as its own text box.
 * @param leaf Where to start.
 * @param root Where to stop (it counts if it's a block).
 * @return The block, or null when there's none up to `root`.
 */
export function getClosestBlockAncestor(leaf: Node, root: Element): Element | null {
	for (let n: Node | null = leaf; n; n = n.parentNode) {
		if (n instanceof Element) {
			if (getComputedStyle(n).display === 'block') return n;
			if (n === root) return null;
		}
	}
	return null;
}

/** @brief One shared range for measuring text nodes, so each check doesn't make a new one. */
let measuring: Range | null = null;

/**
 * @brief Whether a node can be seen now: in the document, at least partly in the window, and not
 * hidden by CSS. Rough on purpose; it decides what's worth checking.
 * @param node The node.
 */
export function isVisible(node: Node): boolean {
	try {
		if (!node?.ownerDocument || !node.isConnected) return false;
		if (node instanceof Element) {
			if (!onScreen(toRect(node.getBoundingClientRect()))) return false;
			if (typeof node.checkVisibility === 'function') return node.checkVisibility();
			const style = getComputedStyle(node);
			return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
		}
		measuring ??= document.createRange();
		measuring.selectNode(node);
		return onScreen(toRect(measuring.getBoundingClientRect()));
	} catch {
		return false;
	}
}

/**
 * @brief The nearest element at or above `node` that passes `test`.
 * @param node Where to start (a text node starts at its parent).
 * @param test What to look for.
 * @return The element, or null.
 */
export function closestWhere(node: Node, test: (el: HTMLElement) => boolean): HTMLElement | null {
	for (let el = node instanceof HTMLElement ? node : node.parentElement; el; el = el.parentElement) {
		if (test(el)) return el;
	}
	return null;
}

/**
 * @brief The kinds of rich editor that need their own handling, and how to recognize each one's
 * root element. The order matters: the first match decides.
 */
const EDITORS = {
	codeMirror: (el: HTMLElement) => el.classList.contains('cm-editor'),
	lexical: (el: HTMLElement) => el.dataset.lexicalEditor === 'true',
	draft: (el: HTMLElement) => el.classList.contains('public-DraftEditor-content'),
	slate: (el: HTMLElement) => el.dataset.slateEditor === 'true',
	ckEditor: (el: HTMLElement) => el.classList.contains('ck-editor__editable'),
	proseMirror: (el: HTMLElement) => el.classList.contains('ProseMirror'),
	quill: (el: HTMLElement) => el.classList.contains('ql-container'),
	trix: (el: HTMLElement) => el.nodeName === 'TRIX-EDITOR',
	gutenberg: (el: HTMLElement) => el.id === 'editor' || el.classList.contains('editor-styles-wrapper'),
	redditComposer: (el: HTMLElement) => el.nodeName === 'SHREDDIT-COMPOSER',
	p2: (el: HTMLElement) => el.id === 'p2' || el.classList.contains('p2'),
} as const;

/** @brief A kind of rich editor Draft§erve recognizes. */
export type EditorKind = keyof typeof EDITORS;

/**
 * @brief The root element of the given kind of editor that `node` is in.
 * @param node A node in the field.
 * @param kind The kind of editor.
 * @return Its root, or null when `node` isn't in one.
 */
export function editorRoot(node: Node, kind: EditorKind): HTMLElement | null {
	return closestWhere(node, EDITORS[kind]);
}

/**
 * @brief Where a field's underlines are drawn: next to the editor's own root, since rich editors
 * redraw what's inside their root and would remove anything Draft§erve put there.
 * @param node The field.
 * @return The element to attach the underline layer to.
 */
export function underlineParent(node: FieldNode): HTMLElement {
	const parent = node.parentElement!;
	if (parent.classList.contains('ProseMirror')) return parent.parentElement ?? parent;
	const quill = editorRoot(node, 'quill');
	if (quill?.parentElement) return quill.parentElement;
	const app = document.getElementById('notion-app');
	if (app?.parentElement) return app.parentElement;
	// In an article, main or section the field's own parent holds the layer, before any editor rule.
	const element = node instanceof HTMLElement ? node : parent;
	if (element.closest('article, main, section') && element.parentElement) return element.parentElement;
	for (const kind of ['draft', 'proseMirror', 'codeMirror', 'slate', 'redditComposer', 'lexical', 'p2', 'gutenberg', 'trix'] as const) {
		const root = editorRoot(node, kind);
		if (root?.parentElement) return root.parentElement;
	}
	return parent;
}

/** @brief A field's text, as checked. */
export type FieldText = {
	/** The text, or null when there's none to read. */
	text: string | null;
	/** True for a code editor that draws one element per line (its text is read line by line). */
	byLines: boolean;
	/** Where the line breaks are in `text` (for code editors). */
	lineBreaks: number[];
};

/**
 * @brief The text in a field: a form box's value, a code editor's lines, or the element's text as
 * it reads on screen.
 * @param node The field.
 */
export function fieldText(node: Node): FieldText {
	let text: string | null;
	const byLines = node instanceof HTMLElement && editorRoot(node, 'codeMirror') != null;
	if (byLines) {
		text = [...(node as HTMLElement).querySelectorAll<HTMLElement>('.cm-line')].map((l) => `${l.textContent ?? ''}\n`).join('');
	} else if (isFormField(node)) {
		text = node.value;
	} else if (node instanceof HTMLElement) {
		text = node.innerText;
	} else {
		text = node.textContent;
	}
	const lineBreaks: number[] = [];
	if (text) for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lineBreaks.push(i);
	return { text, byLines, lineBreaks };
}

/**
 * @brief How a field says its text should be read (a `data-language` of plaintext or markdown).
 * @param node The field.
 */
export function fieldLanguage(node: Node): LintOptions['language'] | undefined {
	if (!(node instanceof Element)) return undefined;
	const language = node.getAttribute('data-language');
	return language === 'plaintext' || language === 'markdown' ? language : undefined;
}

/**
 * @brief The elements above a field that scroll, nearest first, ending with the page itself.
 * Their scrolling moves the field, so the underlines must be redrawn.
 * @param node The field.
 */
export function scrollingAncestors(node: Node): Element[] {
	const found: Element[] = [];
	for (let el = node.parentElement; el; el = el.parentElement) {
		const { overflowX, overflowY } = getComputedStyle(el);
		if (/auto|scroll/.test(overflowX) || /auto|scroll/.test(overflowY)) found.push(el);
	}
	const page = document.scrollingElement ?? document.documentElement;
	if (page && found[found.length - 1] !== page) found.push(page);
	return found;
}
