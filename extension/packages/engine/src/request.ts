/**
 * The AI check's requests to the Draft§erve proxy, shared by the browser extension, VS Code and
 * Draft§erve Desktop, so every checker asks the AI the same way.
 *
 * Each sentence worth checking becomes one request, with the instant check's findings (`known`)
 * and personal-dictionary words (`mine`), so the AI doesn't repeat or contradict them, and the
 * sentences either side (`before`, `after`) for context.
 */

import { dictionaryWords, type Sentence, splitSentences, wordCount } from './sentences';

/** A finding the AI should be told about, relative to the text or sentence it is in. */
export type Known = { start: number; end: number; kind: string };

/** One AI finding, relative to the sentence sent. */
export type ProxyLint = {
	start: number;
	end: number;
	original: string;
	replacement: string;
	lint_kind: string;
	category: string;
	message: string;
	severity?: 'error' | 'suggestion';
	topic?: string;
	/** The AI's own confidence, 0-100 (markdown/archive/53-suggestion-metrics-plan.md, step 2). */
	confidence?: number | null;
	/** Which AI made it, as Draft§erve Desktop reports it (markdown/archive/37-checker-identity-and-model-list-plan.md):
	 * the service and the model the AI's answer named ("Unknown: see error log." when it named none). */
	checker?: { checker: 'ai'; service: string; model: string };
};

/** The body of POST /v1/proofread. */
export type ProofreadBody = {
	text: string;
	extras: string[];
	known: Known[];
	mine: { start: number; end: number }[];
	before: string;
	after: string;
	/** Ask the proxy for its reasoning (the browser's check log). */
	debug?: boolean;
};

/** A sentence to check, with its cache keys and request body. */
export type PlannedCheck = {
	sentence: Sentence;
	/** Changes with anything sent (the text, the known findings, dictionary words, extras). */
	key: string;
	/** Changes only with the sentence and extras: the last answer for this text, whatever was known. */
	textKey: string;
	body: ProofreadBody;
};

export const MIN_WORDS = 3;
export const MAX_SENTENCE_CHARS = 2000;
/** Longer findings (sentence-wide notes like "This sentence is 46 words long") aren't sent as
 * `known`: they would mark the whole sentence as flagged, and the proxy would drop every AI
 * correction inside it. */
export const MAX_KNOWN_CHARS = 40;

/** Small, fast, non-cryptographic string hash (FNV-1a), as hex. */
export function hash(s: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(16);
}

/** A sentence still being typed (no `.`, `!` or `?` at its end) is never sent: grammar is checked
 * only once a sentence is finished (markdown/archive/26-fact-finding-plan.md, step 3). */
export function worthChecking(s: Sentence): boolean {
	if (s.partial || s.text.length > MAX_SENTENCE_CHARS) return false;
	return wordCount(s.text) >= MIN_WORDS;
}

/** The word-level findings inside `sentence`, relative to it. */
export function knownIn(sentence: Sentence, findings: Known[]): Known[] {
	return findings
		.filter((k) => k.end - k.start <= MAX_KNOWN_CHARS)
		.filter((k) => k.start < sentence.end && sentence.start < k.end)
		.map((k) => ({
			start: Math.max(0, k.start - sentence.start),
			end: Math.min(sentence.text.length, k.end - sentence.start),
			kind: k.kind,
		}));
}

/**
 * Every sentence of `text` worth an AI check, with its request.
 * `findings`: the instant check's findings, as offsets in `text`.
 * `extras`: optional checks switched on ("punctuation").
 */
export function planChecks(
	text: string,
	findings: Known[],
	dictionary: Set<string>,
	extras: string[],
): PlannedCheck[] {
	const sentences = splitSentences(text);
	const out: PlannedCheck[] = [];
	sentences.forEach((sentence, i) => {
		if (!worthChecking(sentence)) return;
		const known = knownIn(sentence, findings);
		const mine = dictionaryWords(sentence.text, dictionary);
		out.push({
			sentence,
			key: hash(JSON.stringify([sentence.text, known, mine, extras])),
			textKey: hash(JSON.stringify([sentence.text, extras])),
			body: {
				text: sentence.text,
				extras,
				known,
				mine,
				before: sentences[i - 1]?.text ?? '',
				after: sentences[i + 1]?.text ?? '',
			},
		});
	});
	return out;
}

/** The id an AI finding is ignored by ("Ignore this issue"); the same in every checker. */
export function aiFindingHash(sentence: Sentence, l: ProxyLint): string {
	return `ai:${hash(`${sentence.text}\u001f${l.original}\u001f${l.replacement}`)}`;
}

export type ProofreadResult =
	| { kind: 'ok'; lints: ProxyLint[]; data: Record<string, unknown> }
	/** The proxy rejected the token. */
	| { kind: 'unauthorized' }
	/** Too long for the model; don't retry. */
	| { kind: 'too-long' };

/** How long a check may take before it's given up. The proxy itself waits up to 120 s for the
 * model, but an answer after a minute is no use while typing, and it would hold an AI slot. */
export const CHECK_TIMEOUT_MS = 60_000;
/** How long the proxy's /health may take. */
export const HEALTH_TIMEOUT_MS = 5_000;

/** Why the AI can't be used right now. */
export type AiProblem =
	/** The proxy doesn't answer (off, unreachable, or no answer within the time limit). */
	| 'unreachable'
	/** The proxy answers, but its model isn't running. */
	| 'model-down'
	/** The proxy answered with an error. */
	| 'server-error'
	/** Checks run, but take longer than usual (not a pause). */
	| 'slow'
	/** The address isn't on the private network, so Draft§erve doesn't call it. */
	| 'not-private';

/** What Settings and the Toolbar panel say about an address off the private network. */
export const NOT_PRIVATE_MESSAGE =
	'Draft§erve only talks to an AI server on your own network. Cloud AI goes through Draft§erve Desktop.';

/**
 * Whether `url` is on the private network (markdown/archive/15-cloud-and-retest-plan.md): the browsers never
 * contact an AI outside it directly. Private IPv4 ranges, loopback, and local names (no dot, or
 * ending in .lan, .local, .home.arpa or .internal).
 */
export function isPrivateAddress(url: string): boolean {
	let host: string;
	try {
		host = new URL(url).hostname.toLowerCase();
	} catch {
		return false;
	}
	if (host === 'localhost' || host === '[::1]') return true;
	const ip = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (ip) {
		const [a, b] = [Number(ip[1]), Number(ip[2])];
		return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
	}
	if (host.startsWith('[')) return false; // other IPv6 addresses
	return !host.includes('.') || /\.(lan|local|home\.arpa|internal)$/.test(host);
}

/** Thrown by `proofread` and `checkHealth` when the AI can't be used; `problem` says why. */
export class AiUnavailable extends Error {
	constructor(
		readonly problem: AiProblem,
		message: string,
	) {
		super(message);
		this.name = 'AiUnavailable';
	}
}

/** fetch with a time limit (and `cancel`, to stop it sooner); a failure becomes AiUnavailable. */
async function call(
	url: string,
	init: RequestInit,
	timeoutMs: number,
	onTimeout: AiProblem,
	cancel?: AbortSignal,
): Promise<Response> {
	if (!isPrivateAddress(url)) throw new AiUnavailable('not-private', NOT_PRIVATE_MESSAGE);
	const limit = AbortSignal.timeout(timeoutMs);
	try {
		return await fetch(url, { ...init, signal: cancel ? AbortSignal.any([cancel, limit]) : limit });
	} catch (e) {
		if (cancel?.aborted) throw new AiUnavailable('unreachable', 'Cancelled');
		if (limit.aborted) {
			throw new AiUnavailable(onTimeout, `No answer within ${timeoutMs / 1000} s`);
		}
		throw new AiUnavailable('unreachable', e instanceof Error ? e.message : String(e));
	}
}

/** The proxy's "provider_unavailable" answer (HTTP 503) means its model isn't running. */
async function errorFrom(r: Response): Promise<AiUnavailable> {
	let error = '';
	try {
		error = String(((await r.json()) as { error?: unknown }).error ?? '');
	} catch {
		// Not JSON: an error page from something else on the way.
	}
	return error === 'provider_unavailable'
		? new AiUnavailable('model-down', `HTTP ${r.status}: the model isn't running`)
		: new AiUnavailable('server-error', `HTTP ${r.status}${error ? `: ${error}` : ''}`);
}

/** Ask the proxy about one sentence. Throws AiUnavailable when the AI can't be used. `cancel`
 * stops the request early (AI checks were paused meanwhile). */
export async function proofread(
	proxyUrl: string,
	token: string,
	body: ProofreadBody,
	cancel?: AbortSignal,
): Promise<ProofreadResult> {
	const r = await call(
		`${proxyUrl.replace(/\/+$/, '')}/v1/proofread`,
		{
			method: 'POST',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		},
		CHECK_TIMEOUT_MS,
		'slow',
		cancel,
	);
	if (r.status === 401) return { kind: 'unauthorized' };
	if (r.status === 413) return { kind: 'too-long' };
	if (!r.ok) throw await errorFrom(r);
	let data: Record<string, unknown>;
	try {
		data = (await r.json()) as Record<string, unknown>;
	} catch (e) {
		throw new AiUnavailable('server-error', `Unreadable answer: ${e instanceof Error ? e.message : e}`);
	}
	return { kind: 'ok', lints: data.lints as ProxyLint[], data };
}

export type HealthResult = { kind: 'ok'; data: Record<string, unknown> } | { kind: 'unauthorized' };

/** Ask the proxy whether it and its model are up. Throws AiUnavailable when not. */
export async function checkHealth(proxyUrl: string, token: string): Promise<HealthResult> {
	const r = await call(
		`${proxyUrl.replace(/\/+$/, '')}/health`,
		{ headers: { Authorization: `Bearer ${token}` } },
		HEALTH_TIMEOUT_MS,
		'unreachable',
	);
	if (r.status === 401) return { kind: 'unauthorized' };
	if (!r.ok) throw await errorFrom(r);
	let data: Record<string, unknown>;
	try {
		data = (await r.json()) as Record<string, unknown>;
	} catch (e) {
		throw new AiUnavailable('server-error', `Unreadable answer: ${e instanceof Error ? e.message : e}`);
	}
	if (data.ok === false) throw new AiUnavailable('model-down', "The proxy is up, but its model isn't running");
	return { kind: 'ok', data };
}
