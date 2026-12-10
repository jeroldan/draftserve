/**
 * DraftServe check log: an opt-in record of what the AI checked and suggested, and what the
 * writer accepted or ignored. It is stored only in this browser (chrome.storage.local) and is
 * never sent anywhere. While it is on, the badge, the panel and Options show a warning.
 *
 * The writer can download it as a JSON file (Options → Check log) to share it for debugging.
 */

const LOG_KEY = 'checkLog';
const ENABLED_KEY = 'checkLogEnabled';
const MAX_ENTRIES = 500;

export type LogEntry = { time: string; type: 'check' | 'accept' | 'ignore'; [key: string]: unknown };

export class CheckLog {
	enabled = false;
	private entries: LogEntry[] = [];
	private saveTimer?: ReturnType<typeof setTimeout>;

	async load(): Promise<void> {
		const s = await chrome.storage.local.get({ [ENABLED_KEY]: false, [LOG_KEY]: [] });
		this.enabled = s[ENABLED_KEY] === true;
		this.entries = Array.isArray(s[LOG_KEY]) ? s[LOG_KEY] : [];
	}

	async setEnabled(enabled: boolean): Promise<void> {
		this.enabled = enabled;
		await chrome.storage.local.set({ [ENABLED_KEY]: enabled });
	}

	count(): number {
		return this.entries.length;
	}

	all(): LogEntry[] {
		return this.entries;
	}

	async clear(): Promise<void> {
		this.entries = [];
		await chrome.storage.local.set({ [LOG_KEY]: [] });
	}

	/** One AI check: what was sent, what each AI pass answered, what was kept or dropped. */
	addCheck(host: string, body: object, response: any, kept: object[]): void {
		const debug = response?.debug ?? {};
		this.add({
			type: 'check',
			host,
			request: body,
			passes: debug.passes,
			dropped: debug.dropped,
			kept,
			ms: response?.elapsed_ms,
			provider: response?.provider,
		});
	}

	/** The writer accepted or ignored an issue (from any source: Instant or AI). */
	addEvent(type: 'accept' | 'ignore', details: Record<string, unknown>): void {
		this.add({ type, ...details });
	}

	private add(entry: Omit<LogEntry, 'time'>): void {
		if (!this.enabled) return;
		this.entries.push({ time: new Date().toISOString(), ...entry } as LogEntry);
		if (this.entries.length > MAX_ENTRIES) this.entries.splice(0, this.entries.length - MAX_ENTRIES);
		// Batch writes: typing can produce several checks a second.
		clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			chrome.storage.local.set({ [LOG_KEY]: this.entries });
		}, 500);
	}
}
