/**
 * Draft§erve: examples of correct usage on the card, for words that are easy to mix up.
 *
 * A finding gets examples when the flagged word and the fix are both in one group below
 * (there → their). It works the same for Instant and AI findings, because it looks at the
 * words, not the rule. The card shows the writer's word first, then the fix.
 *
 * Every meaning was checked on 2026-10-04 against three dictionaries (the user's rule: three
 * credible sources), at these addresses with the word at the end:
 * - Cambridge: https://dictionary.cambridge.org/dictionary/english/<word>
 * - Oxford Learner's: https://www.oxfordlearnersdictionaries.com/definition/english/<word>
 * - American Heritage: https://www.ahdictionary.com/word/search.html?q=<word>
 * Contractions use a hyphen at Cambridge and Oxford (they-re, it-s); Oxford files "affect"
 * as affect1. The example sentences are Draft§erve's own.
 *
 * No imports, so the VS Code extension can use this file directly (like lookup.ts).
 */

export type WordUse = {
	word: string;
	/** Short meaning, in plain words. */
	meaning: string;
	example: string;
};

const GROUPS: WordUse[][] = [
	[
		{ word: 'there', meaning: 'that place, or that something exists', example: 'Are there any seats left over there?' },
		{ word: 'their', meaning: 'belonging to them', example: 'Their car is in the shop.' },
		{ word: "they're", meaning: 'they are', example: "They're coming at six." },
	],
	[
		{ word: 'its', meaning: 'belonging to it', example: 'The dog wagged its tail.' },
		{ word: "it's", meaning: 'it is, or it has', example: "It's raining, and it's been cold all week." },
	],
	[
		{ word: 'your', meaning: 'belonging to you', example: 'Is this your coat?' },
		{ word: "you're", meaning: 'you are', example: "You're right on time." },
	],
	[
		{ word: 'whose', meaning: 'belonging to which person', example: 'Whose phone is ringing?' },
		{ word: "who's", meaning: 'who is, or who has', example: "Who's coming to dinner?" },
	],
	[
		{ word: 'were', meaning: 'past form of "are"', example: 'We were late.' },
		{ word: "we're", meaning: 'we are', example: "We're almost home." },
		{ word: 'where', meaning: 'in or to what place', example: 'Where do you live?' },
	],
	[
		{ word: 'to', meaning: 'toward, or before a verb', example: 'I went to the store to buy milk.' },
		{ word: 'too', meaning: 'also, or more than enough', example: "It's too hot, and I'm tired too." },
		{ word: 'two', meaning: 'the number 2', example: 'She has two sisters.' },
	],
	[
		{ word: 'then', meaning: 'at that time, or next', example: 'We ate, and then we left.' },
		{ word: 'than', meaning: 'used to compare', example: 'This road is shorter than that one.' },
	],
	[
		{ word: 'affect', meaning: 'to influence (a verb)', example: 'The weather affects my mood.' },
		{ word: 'effect', meaning: 'a result (a noun)', example: 'The medicine had no effect.' },
	],
	[
		{ word: 'lose', meaning: 'to fail to keep, find or win', example: "Don't lose your keys." },
		{ word: 'loose', meaning: 'not tight or not fixed', example: 'This screw is loose.' },
	],
	[
		{ word: 'accept', meaning: 'to agree to, or take what is offered', example: 'I accept your offer.' },
		{ word: 'except', meaning: 'not including', example: 'Everyone came except Sam.' },
	],
	[
		{ word: 'advice', meaning: 'a suggestion (a noun)', example: 'Thanks for the advice.' },
		{ word: 'advise', meaning: 'to suggest (a verb)', example: 'I advise you to wait.' },
	],
];

function normalize(word: string): string {
	return word.trim().toLowerCase().replace(/[’‘]/g, "'");
}

/** Examples for a finding that swaps one word for another, or null when the pair isn't listed. */
export function examplesFor(original: string, replacement: string): WordUse[] | null {
	const a = normalize(original);
	const b = normalize(replacement);
	if (!a || !b || a === b) return null;
	for (const group of GROUPS) {
		const from = group.find((u) => u.word === a);
		const to = group.find((u) => u.word === b);
		if (from && to) return [from, to];
	}
	return null;
}
