/** A sentence inside a larger text. Offsets are JavaScript string indices. */
export type Sentence = {
	start: number;
	end: number;
	text: string;
	/** True when the sentence has no ending punctuation yet (the writer may still be typing). */
	partial: boolean;
};

const SENTENCE = /[^.!?\n]+(?:[.!?]+["'”’)\]]*|\n|$)/g;
const LETTER = /\p{L}/u;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/** A period that doesn't end a sentence: titles and common abbreviations ("Dr.", "etc."),
 * single letters ("e.g.", "i.e.", "a.m.", initials "J. R."). */
const ABBREVIATION =
	/(?:^|[\s(.])(?:\p{L}|Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|Ave|Gen|Rev|vs|etc|approx|Inc|Ltd|Co|No|Fig|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.$/iu;

/** Split text into sentences, keeping offsets. Blank or letterless pieces are dropped. */
export function splitSentences(text: string): Sentence[] {
	const out: Sentence[] = [];
	for (const [index, raw] of mergedPieces(text)) {
		const lead = raw.length - raw.trimStart().length;
		const body = raw.trim();
		if (!body || !LETTER.test(body)) continue;
		const start = index + lead;
		out.push({
			start,
			end: start + body.length,
			text: body,
			partial: !/[.!?]["'”’)\]]*$/.test(body),
		});
	}
	return out;
}

/** The regex pieces, re-joined where a period is part of an abbreviation ("Dr. Smith") or a
 * decimal number ("2.5"), so the AI never gets half a sentence. */
function mergedPieces(text: string): [number, string][] {
	const pieces: [number, string][] = [];
	for (const m of text.matchAll(SENTENCE)) {
		const index = m.index ?? 0;
		const prev = pieces[pieces.length - 1];
		const joinable =
			prev != null &&
			!prev[1].endsWith('\n') &&
			(ABBREVIATION.test(prev[1].trimEnd()) || (/\d\.$/.test(prev[1]) && /^\d/.test(m[0])));
		if (joinable) {
			prev[1] = text.slice(prev[0], index + m[0].length);
		} else {
			pieces.push([index, m[0]]);
		}
	}
	return pieces;
}

export function wordCount(text: string): number {
	return text.match(WORD)?.length ?? 0;
}

/** Offsets of every word in `text` that is in `dictionary`. */
export function dictionaryWords(
	text: string,
	dictionary: Set<string>,
): { start: number; end: number }[] {
	if (dictionary.size === 0) return [];
	const out = [];
	for (const m of text.matchAll(WORD)) {
		const w = m[0];
		if (dictionary.has(w) || dictionary.has(w.toLowerCase())) {
			const start = m.index ?? 0;
			out.push({ start, end: start + w.length });
		}
	}
	// Entries with a symbol inside ("Draft§erve") aren't one WORD, so look for them as they are.
	const lower = text.toLowerCase();
	for (const entry of dictionary) {
		if (!/[^\p{L}\p{N}'’-]/u.test(entry) || !LETTER.test(entry)) continue;
		const needle = entry.toLowerCase();
		for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, i + 1)) {
			const end = i + entry.length;
			const exact = text.slice(i, end) === entry || entry === needle;
			const edge = (c: string | undefined) => c == null || !/[\p{L}\p{N}]/u.test(c);
			if (exact && edge(text[i - 1]) && edge(text[end])) out.push({ start: i, end });
		}
	}
	return out.sort((a, b) => a.start - b.start);
}
