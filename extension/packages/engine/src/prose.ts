/**
 * The readable prose of a document, for the AI stage.
 *
 * Markdown and commit messages carry syntax the AI shouldn't see (code blocks, link targets,
 * `#` comments, list markers), and prose is often hard-wrapped. This hides the syntax, joins
 * wrapped lines, collapses whitespace, and keeps `map[i]` = the document offset of `text[i]`,
 * so findings in the clean text can be placed back in the document exactly.
 *
 * Paragraph breaks become "\n" (the sentence splitter never joins across them); a single
 * newline inside a paragraph becomes a space.
 */

export type Prose = {
	text: string;
	/** Document offset of each character of `text`; one extra entry for the end. */
	map: number[];
};

/** Line-start syntax: headings, quotes, list items, task boxes. */
const LINE_PREFIX = /^[ \t]*(?:#{1,6}[ \t]+|(?:>[ \t]?)+|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)/;
const FENCE = /^[ \t]*(```|~~~)/;
const TABLE_ROW = /^[ \t]*\|/;
const RULE = /^[ \t]*(?:[-*_][ \t]*){3,}$/;
const REFERENCE_DEF = /^[ \t]*\[[^\]]+\]:\s/;
const SCISSORS = /^# -+ >8 -+$/;

export function extractProse(doc: string, languageId: string): Prose {
	const hidden = new Uint8Array(doc.length);
	const blockStart = new Set<number>(); // offsets of lines that start a new paragraph
	const hide = (from: number, to: number) => hidden.fill(1, from, to);
	const commit = languageId === 'git-commit' || languageId === 'scminput';
	const markdown = languageId === 'markdown' || languageId === 'quarto';

	// Line by line: block syntax.
	let inFence: string | null = null;
	let offset = 0;
	let prevBlank = true;
	let frontMatter = markdown && doc.startsWith('---\n');
	for (const line of doc.split('\n')) {
		const start = offset;
		const end = offset + line.length;
		offset = end + 1;

		if (commit) {
			if (SCISSORS.test(line)) {
				hide(start, doc.length);
				break;
			}
			if (line.startsWith('#')) {
				hide(start, end);
				continue;
			}
		}

		if (frontMatter) {
			hide(start, end);
			if (start > 0 && /^(---|\.\.\.)\s*$/.test(line)) frontMatter = false;
			continue;
		}

		const fence = FENCE.exec(line);
		if (inFence) {
			hide(start, end);
			if (fence && fence[1] === inFence) inFence = null;
			prevBlank = true;
			continue;
		}
		if (markdown && fence) {
			inFence = fence[1];
			hide(start, end);
			prevBlank = true;
			continue;
		}

		const blank = line.trim() === '';
		if (markdown && (TABLE_ROW.test(line) || RULE.test(line) || REFERENCE_DEF.test(line))) {
			hide(start, end);
			prevBlank = true;
			continue;
		}

		const prefix = LINE_PREFIX.exec(line);
		if (prefix && (markdown || /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]/.test(line))) {
			hide(start, start + prefix[0].length);
			blockStart.add(start);
			// A heading is a paragraph of its own.
			if (/^[ \t]*#/.test(line)) blockStart.add(offset);
		}
		if (prevBlank && !blank) blockStart.add(start);
		prevBlank = blank;
	}

	// Inline Markdown syntax.
	if (markdown) {
		const hideMatches = (re: RegExp, keep?: (m: RegExpExecArray) => [number, number] | null) => {
			for (const m of doc.matchAll(re)) {
				const s = m.index ?? 0;
				const k = keep?.(m as RegExpExecArray);
				if (k) {
					hide(s, s + k[0]);
					hide(s + k[1], s + m[0].length);
				} else {
					hide(s, s + m[0].length);
				}
			}
		};
		hideMatches(/<!--[\s\S]*?-->/g);
		hideMatches(/!\[[^\]\n]*\]\([^)\n]*\)/g); // images
		// Links: keep the link text only.
		hideMatches(/\[([^\]\n]+)\](?:\([^)\n]*\)|\[[^\]\n]*\])/g, (m) => [1, 1 + m[1].length]);
		hideMatches(/<(?:https?:|mailto:)[^>\s]+>/g); // autolinks
		hideMatches(/<\/?[A-Za-z][^>\n]*>/g); // HTML tags
		hideMatches(/\*\*|__|~~/g);
		hideMatches(/(?<![\p{L}\p{N}*_])[*_](?=\S)|(?<=\S)[*_](?![\p{L}\p{N}*_])/gu);
	}

	// Build the clean text.
	let text = '';
	const map: number[] = [];
	const lastIsSpace = () => text.endsWith(' ') || text.endsWith('\n');
	for (let i = 0; i < doc.length; i++) {
		if (hidden[i]) continue;
		const c = doc[i];
		if (c === '\r') continue; // Windows line endings: the \n that follows does the work
		if (c === '\n') {
			const breaks = blockStart.has(i + 1);
			if (text === '') continue;
			if (breaks) {
				if (text.endsWith(' ')) {
					text = text.slice(0, -1);
					map.pop();
				}
				if (!text.endsWith('\n')) {
					text += '\n';
					map.push(i);
				}
			} else if (!lastIsSpace()) {
				text += ' ';
				map.push(i);
			}
			continue;
		}
		if (c === ' ' || c === '\t') {
			if (text !== '' && !lastIsSpace()) {
				text += ' ';
				map.push(i);
			}
			continue;
		}
		text += c;
		map.push(i);
	}
	map.push(doc.length);
	return { text, map };
}

/** Document range [start, end) for clean-text range [start, end). */
export function toDocument(prose: Prose, start: number, end: number): [number, number] {
	if (end <= start) return [prose.map[start], prose.map[start]];
	return [prose.map[start], prose.map[end - 1] + 1];
}

/** Clean-text offset of the first character at or after document offset `docOffset`. */
export function toProse(prose: Prose, docOffset: number): number {
	let lo = 0;
	let hi = prose.map.length - 1;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (prose.map[mid] < docOffset) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}
