/**
 * Draft§erve "See rule reference": a web search that explains the rule behind a finding.
 *
 * No imports, so the VS Code extension can use this file directly (like the engine's sentences.ts).
 *
 * Query, best first:
 * 1. The finding's `topic`, a short grammar term from the proxy ("compound adjective hyphen").
 *    It never contains the writer's own words.
 * 2. Spelling: the word plus "spelling" (search engines answer "did you mean").
 * 3. The reason text. For AI findings the quoted parts are the writer's words, so they're
 *    dropped; the instant check's quoted parts are rule words ("an", "a"), so they stay.
 */

export type LookupEngine = 'google' | 'duckduckgo' | 'bing';

export const LOOKUP_ENGINES: Record<LookupEngine, { label: string; url: string }> = {
	google: { label: 'Google', url: 'https://www.google.com/search?q=' },
	duckduckgo: { label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
	bing: { label: 'Bing', url: 'https://www.bing.com/search?q=' },
};

export const DEFAULT_LOOKUP_ENGINE: LookupEngine = 'google';

export type LookupInput = {
	topic?: string;
	/** The reason shown to the writer; may contain HTML (<code>). */
	message: string;
	problemText: string;
	/** The finding's kind ("Spelling", "Punctuation", …). */
	kind: string;
	/** True for AI findings. */
	ai: boolean;
};

const SUBJECT = /\b(grammar|punctuation|spelling|usage|hyphen|comma)/i;

export function lookupQuery(l: LookupInput): string {
	const topic = l.topic?.trim();
	if (topic) return SUBJECT.test(topic) ? topic : `${topic} grammar`;

	if (!l.ai && (l.kind === 'Spelling' || l.kind === 'Typo')) {
		return `${l.problemText.trim()} spelling`;
	}

	let text = l.message
		.replace(/<code>([^<]*)<\/code>/g, l.ai ? ' ' : ' $1 ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&[a-z]+;|&#\d+;/g, ' ');
	if (l.ai) text = text.replace(/'[^']*'|"[^"]*"|“[^”]*”|‘[^’]*’|`[^`]*`/g, ' ');
	else text = text.replace(/[`"“”]/g, '');
	text = text.replace(/\s+/g, ' ').trim().replace(/[.!?]$/, '');
	if (text.length > 120) text = text.slice(0, 120).replace(/\s+\S*$/, '');
	return SUBJECT.test(text) ? text : `${text} grammar`;
}

/** The query for an on-page finding (browser card and panel). */
export function lookupQueryForLint(
	lint: { topic?: string; message_html: string; problem_text: string; lint_kind: string },
	ai: boolean,
): string {
	return lookupQuery({
		topic: lint.topic,
		message: lint.message_html,
		problemText: lint.problem_text,
		kind: lint.lint_kind,
		ai,
	});
}

export function lookupUrl(query: string, engine: string = DEFAULT_LOOKUP_ENGINE): string {
	const e = LOOKUP_ENGINES[engine as LookupEngine] ?? LOOKUP_ENGINES[DEFAULT_LOOKUP_ENGINE];
	return e.url + encodeURIComponent(query);
}
