/**
 * Draft§erve error log: problems Draft§erve ran into, with the details needed to understand them,
 * for the user to read in Settings → Error log or send to support. Always on, stored only in this
 * browser (chrome.storage.local), never sent anywhere.
 *
 * Only the background writes it (one writer, so entries from several tabs aren't lost); pages and
 * the popup send theirs with ToBackground.logError().
 */

export const ERROR_LOG_KEY = 'errorLog';
// One update logs an entry per open tab (markdown/archive/24-page-swap-retest-plan.md), so this is room for that.
const MAX_ENTRIES = 500;

export type ErrorLogEntry = {
	time: string;
	/** The page it happened on, if any. */
	page?: string;
	/** What went wrong, in a sentence. */
	what: string;
	/** What Draft§erve found, for working out why. */
	details?: Record<string, unknown>;
	/** The version that logged it (0.12.12 and later; markdown/archive/34-error-log-cleanup-plan.md). */
	version?: string;
};

let writing: Promise<void> = Promise.resolve();

/** Background only: add an entry (newest last).
 *
 * Never fails. When the log itself can't be written (Chrome shuts the background down, for
 * example on a reload, and its storage answers "No SW"), the entry goes to the background's
 * console instead, and the next entry is written as usual. A failed write used to reject every
 * later entry too, and was listed by Chrome as the extension's error. */
export function appendError(entry: Omit<ErrorLogEntry, 'time' | 'version'>): Promise<void> {
	let version = '';
	try {
		version = chrome.runtime.getManifest().version;
	} catch (e) {
		console.error("Draft§erve couldn't read its version for the error log:", e);
	}
	const timed = { time: new Date().toISOString(), version, ...entry };
	writing = writing.then(async () => {
		try {
			const s = await chrome.storage.local.get({ [ERROR_LOG_KEY]: [] });
			const entries: ErrorLogEntry[] = Array.isArray(s[ERROR_LOG_KEY]) ? s[ERROR_LOG_KEY] : [];
			entries.push(timed);
			if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
			await chrome.storage.local.set({ [ERROR_LOG_KEY]: entries });
		} catch (e) {
			console.info("Draft§erve couldn't write its error log:", String(e), timed);
		}
	});
	return writing;
}

export async function readErrors(): Promise<ErrorLogEntry[]> {
	const s = await chrome.storage.local.get({ [ERROR_LOG_KEY]: [] });
	return Array.isArray(s[ERROR_LOG_KEY]) ? s[ERROR_LOG_KEY] : [];
}

/** An entry's id for Draft§erve Desktop's collected error logs: its time and a short hash of the
 * whole entry (entries never change once written). */
export function errorKey(entry: ErrorLogEntry): string {
	let h = 0x811c9dc5;
	for (const c of JSON.stringify(entry)) {
		h ^= c.codePointAt(0) ?? 0;
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return `${entry.time}|${h.toString(36)}`;
}

/** Background only: keep the entries `keep` accepts (Draft§erve Desktop's Clear removes entries
 * here too). In the same queue as appendError, so an entry being added isn't lost. */
export function keepErrors(keep: (entry: ErrorLogEntry) => boolean): Promise<void> {
	writing = writing.then(async () => {
		try {
			const s = await chrome.storage.local.get({ [ERROR_LOG_KEY]: [] });
			const entries: ErrorLogEntry[] = Array.isArray(s[ERROR_LOG_KEY]) ? s[ERROR_LOG_KEY] : [];
			const kept = entries.filter(keep);
			if (kept.length !== entries.length) await chrome.storage.local.set({ [ERROR_LOG_KEY]: kept });
		} catch (e) {
			console.info("Draft§erve couldn't update its error log:", String(e));
		}
	});
	return writing;
}

export async function clearErrors(): Promise<void> {
	writing = writing.then(() => chrome.storage.local.set({ [ERROR_LOG_KEY]: [] }));
	await writing;
}

/** An entry's details as text: lists (such as a snapshot's tabs and windows) one item per line. */
function detailsAsText(details: Record<string, unknown>): string {
	const plain: Record<string, unknown> = {};
	const lists: string[] = [];
	for (const [key, value] of Object.entries(details)) {
		if (Array.isArray(value)) {
			lists.push(`  ${key}:`, ...value.map((item) => `    ${JSON.stringify(item)}`));
		} else {
			plain[key] = value;
		}
	}
	return [Object.keys(plain).length ? `  ${JSON.stringify(plain)}` : '', ...lists].filter(Boolean).join('\n');
}

/** The log as text, for copying into a message to support. */
export function errorsAsText(entries: ErrorLogEntry[]): string {
	return entries
		.map((e) =>
			[`${e.time}  ${e.what}`, e.page ? `  Page: ${e.page}` : '', e.details ? detailsAsText(e.details) : '']
				.filter(Boolean)
				.join('\n'),
		)
		.join('\n\n');
}
