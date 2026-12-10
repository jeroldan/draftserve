/**
 * Draft§erve Desktop's hub, the browser's side (markdown/archive/04-windows_plan.md, step 5).
 *
 * Draft§erve Desktop passes settings and words between the Draft§erve copies on the PC. The
 * browser reaches it through native messaging: Draftserve.exe, started by the browser, relays
 * between this port and the hub. Local first: this browser keeps and uses its own data, and
 * checking never waits for the hub. When the hub isn't there, nothing is shown and nothing is
 * logged; the browser tries again later.
 *
 * The protocol (windows/Draftserve.Hub/Protocol.cs), one message at a time:
 *   → hello {client, id, version, name, store?, cursors}
 *   ← welcome {store, kinds, snapshot}   (sent again when the user changes the sync grid)
 *   → sync {snapshot, changes}
 *   ← changes {changes, cursors}
 *   → changes {changes}
 *
 * The mirror: for each synced kind, the values (in the hub's format) the hub last agreed on.
 * A local change is found by comparing storage with the mirror, so changes made while the hub
 * was away (or the browser was closed) are found the same way when it's back. A change from
 * the hub updates the mirror before storage, so writing it isn't taken for a local change.
 */

import type { ProxyLint } from 'draftserve-engine';
import { CONFLICT_IGNORED_KEY } from '../conflicts';
import { DESKTOP_HOST } from '../desktop';
import { ERROR_LOG_KEY, type ErrorLogEntry, errorKey, keepErrors } from '../errorLog';
import { FLAGGED_KEY } from '../flagged';

/** One kind's data in the hub's format: key → value. */
type HubMap = Record<string, unknown>;
type Storage = Record<string, unknown>;

type Change = { kind: string; key: string; value?: unknown; deleted?: boolean; time: number };

/** How one kind of data is kept in this browser's storage. */
type KindDef = {
	/** Whether a storage key holds this kind's data. */
	owns: (storageKey: string) => boolean;
	/** The kind's data, from all of storage. */
	read: (all: Storage) => HubMap;
	/** The storage writes that make the kind equal to `map` (`all` is current storage). */
	write: (map: HubMap, all: Storage) => { set: Storage; remove: string[] };
	/** Instead of `write`, for data with its own writer (the error log): the keys the hub removed. */
	apply?: (removed: Set<string>) => Promise<void>;
};

const DOMAIN_PREFIX = 'domainStatus ';

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s) => typeof s === 'string') : []);
const keysOf = (map: HubMap) => Object.keys(map).filter((k) => map[k] !== undefined);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The checker's ignored findings: `{"context_hashes":[…]}` with 64-bit numbers, which JSON.parse
 * would round, so they're read and written as text. */
function contextHashes(exported: unknown): string[] {
	if (typeof exported !== 'string') return [];
	const list = /"context_hashes"\s*:\s*\[([^\]]*)\]/.exec(exported)?.[1] ?? '';
	return list.match(/\d+/g) ?? [];
}

export const KINDS: Record<string, KindDef> = {
	dictionary: {
		owns: (k) => k === 'userDictionary',
		read: (all) => Object.fromEntries(strings(all.userDictionary).map((w) => [w, true])),
		write: (map) => ({ set: { userDictionary: keysOf(map) }, remove: [] }),
	},
	ignored: {
		// Ignored instant-check findings ("h:" + hash) and AI findings (their own "ai:" ids).
		owns: (k) => k === 'ignoredLints' || k === 'aiIgnored',
		read: (all) =>
			Object.fromEntries([
				...contextHashes(all.ignoredLints).map((h) => [`h:${h}`, true]),
				...strings(all.aiIgnored).map((id) => [id, true]),
			]),
		write: (map) => {
			const keys = keysOf(map);
			const hashes = keys.filter((k) => k.startsWith('h:') && /^\d+$/.test(k.slice(2))).map((k) => k.slice(2));
			return {
				set: {
					ignoredLints: `{"context_hashes":[${hashes.join(',')}]}`,
					aiIgnored: keys.filter((k) => !k.startsWith('h:')),
				},
				remove: [],
			};
		},
	},
	flagged: {
		owns: (k) => k === FLAGGED_KEY,
		read: (all) =>
			Object.fromEntries(
				(Array.isArray(all[FLAGGED_KEY]) ? (all[FLAGGED_KEY] as unknown[]) : [])
					.filter((f): f is Record<string, unknown> => isObject(f) && typeof f.time === 'string')
					.map((f) => [f.time as string, f]),
			),
		write: (map) => ({
			set: { [FLAGGED_KEY]: keysOf(map).sort().map((k) => map[k]) },
			remove: [],
		}),
	},
	ai: {
		owns: (k) => k === 'aiSettings',
		read: (all) => {
			const s = isObject(all.aiSettings) ? all.aiSettings : {};
			return Object.fromEntries(
				['proxyUrl', 'token', 'enabled', 'checks'].filter((k) => s[k] !== undefined).map((k) => [k, s[k]]),
			);
		},
		write: (map, all) => ({
			set: { aiSettings: { ...(isObject(all.aiSettings) ? all.aiSettings : {}), ...map } },
			remove: [],
		}),
	},
	sites: {
		owns: (k) => k.startsWith(DOMAIN_PREFIX) || k === 'defaultEnable',
		read: (all) => {
			const map: HubMap = {};
			for (const [k, v] of Object.entries(all)) {
				if (typeof v !== 'boolean') continue;
				if (k.startsWith(DOMAIN_PREFIX)) map[k.slice(DOMAIN_PREFIX.length)] = v;
				else if (k === 'defaultEnable') map['*'] = v;
			}
			return map;
		},
		write: (map, all) => {
			const set: Storage = {};
			for (const k of keysOf(map)) set[k === '*' ? 'defaultEnable' : DOMAIN_PREFIX + k] = map[k];
			const remove = Object.keys(all).filter(
				(k) => KINDS.sites.owns(k) && !(k in set) && typeof all[k] === 'boolean',
			);
			return { set, remove };
		},
	},
	errors: {
		// Collected by Draft§erve Desktop: the hub never sends another copy's entries here, only the
		// removals made by its Clear (markdown/archive/10-desktop-flagged-and-errors-plan.md).
		owns: (k) => k === ERROR_LOG_KEY,
		read: (all) =>
			Object.fromEntries(
				(Array.isArray(all[ERROR_LOG_KEY]) ? (all[ERROR_LOG_KEY] as ErrorLogEntry[]) : [])
					.filter((e) => isObject(e) && typeof e.time === 'string')
					.map((e) => [errorKey(e), e]),
			),
		write: () => ({ set: {}, remove: [] }),
		// Only the removed entries go: one logged meanwhile stays.
		apply: (removed) => keepErrors((e) => !removed.has(errorKey(e))),
	},
	checkers: {
		owns: (k) => k === CONFLICT_IGNORED_KEY,
		read: (all) => Object.fromEntries(strings(all[CONFLICT_IGNORED_KEY]).map((id) => [id, true])),
		write: (map) => ({ set: { [CONFLICT_IGNORED_KEY]: keysOf(map) }, remove: [] }),
	},
};

/** What this browser keeps about the hub (`chrome.storage.local`, not synced). */
type HubCopy = {
	/** This copy's own id, made once (two browser profiles are two copies). */
	id: string;
	/** The hub's store the cursors and mirror belong to. */
	store?: string;
	cursors: Record<string, number>;
	mirror: Record<string, HubMap>;
};

export const HUB_COPY_KEY = 'hubCopy';

export type HubState =
	| 'no-permission' // the user hasn't connected this browser yet
	| 'connecting'
	| 'connected'
	| 'not-installed' // the browser can't find Draft§erve Desktop
	| 'not-running' // it's installed, but the hub didn't answer
	| 'paused'; // no answer after the fast tries: no more tries until the user clicks "Check again" (plan 71, step 3)

/** The connection, the kinds synced, and Draft§erve Desktop's Text Selection Checker shortcut when it
 * has said (its "desktopInfo" message; markdown/archive/45-text-selection-checker-fixes-plan.md). */
/** Whether browsers can use the AI, from Draft§erve Desktop's "aiStatus" message
 * (markdown/archive/69-ai-status-without-test-requests-plan.md, step 5). */
export type AiStatus = { usable: true } | { usable: false; error: string };

export type HubStatus = { state: HubState; kinds: string[]; shortcut?: string };

/** The browser's selected text for Draft§erve Desktop's "selectionQuery" (markdown/archive/48-memory-use-plan.md, C6):
 * the text and whether it can be changed, or why it can't be read. */
export type SelectionRead = { text?: string; editable?: boolean; error?: string };

/** One finding from Draft§erve Desktop's checkers (windows/Draftserve.Hub/Protocol.cs, Finding):
 * the text from `start` to `end` (string positions in the text asked about), with its fixes. */
export type Finding = {
	start: number;
	end: number;
	word: string;
	suggestions: string[];
	kind: string;
	message: string;
	checker: string;
	confidence?: number;
};

/** Desktop's answer to a check (and a note when a checker couldn't run), or why there's none. */
export type CheckAnswer = { findings: Finding[]; note?: string } | { error: string };

/** Cloud AI's answer for one sentence (in the proxy's format), or why there's none. */
/** Draft§erve Desktop's cloud AI answer: the findings, or why there are none. `oneRequest`: only this
 * sentence failed (too long for the model, declined), so AI checks don't pause for it
 * (markdown/archive/34-error-log-cleanup-plan.md). */
export type CloudAnswer = { lints: ProxyLint[] } | { error: string; oneRequest?: boolean };

const CHECK_TIMEOUT_MS = 10_000;
/** A cloud model can take a while; the AI's own limit (CHECK_TIMEOUT_MS) is 60 s. */
const CLOUD_TIMEOUT_MS = 60_000;

/** A request made while the connection is still being set up (for example just after an update)
 * waits this long for it, instead of saying Draft§erve Desktop isn't running. */
const CONNECT_WAIT_MS = 5_000;

/** After Draft§erve Desktop starts or is updated, try each 30 seconds for 3 minutes (6 tries), so Desktop's waiting
 * window sees the connection soon (markdown/58-thesaurus-and-rephrase-plan.md, step 2i). After that, stop trying
 * until the user clicks "Check again" (markdown/archive/71-packed-installs-and-default-off-plan.md, step 3). */
const RETRY_FIRST_MS = 30_000;
const RETRY_FAST_TRIES = 6;
/** Tests only: a shorter wait between tries, so the pause comes in seconds (plan 71, test table row 8).
 * Used only when it is a number from 100 to RETRY_FIRST_MS; read at each start(). */
export const HUB_RETRY_TEST_KEY = 'hubRetryTestMs';
const SEND_DELAY_MS = 500;

function sameValue(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/** The changes that turn `from` into `to`. */
function diff(kind: string, from: HubMap, to: HubMap, time: number): Change[] {
	const out: Change[] = [];
	for (const key of keysOf(to)) if (!sameValue(from[key], to[key])) out.push({ kind, key, value: to[key], time });
	for (const key of keysOf(from)) if (to[key] === undefined) out.push({ kind, key, deleted: true, time });
	return out;
}

export class HubClient {
	private port: chrome.runtime.Port | null = null;
	private state: HubState = 'no-permission';
	/** The kinds the hub syncs for this browser (from its last welcome). */
	private kinds: string[] = [];
	/** Tries made since the last connection. */
	private fastTries = 0;
	/** The wait between tries: RETRY_FIRST_MS, or the tests' HUB_RETRY_TEST_KEY. */
	private retryWaitMs = RETRY_FIRST_MS;
	private retry: ReturnType<typeof setTimeout> | undefined;
	/** Kinds changed here and not sent yet. */
	private pending = new Set<string>();
	private sendTimer: ReturnType<typeof setTimeout> | undefined;
	/** One step at a time: messages from the hub and local changes never interleave. */
	private queue: Promise<void> = Promise.resolve();
	/** Requests to the desktop app (checks, cloud AI) waiting for their answer, by id. */
	private waiting = new Map<string, (answer: Record<string, unknown> | { error: string }) => void>();
	/** Starting up or connecting: not settled yet. */
	private starting = false;
	/** Waiting for the connection to be settled (connected, or known not to be). */
	private settledWaiters: (() => void)[] = [];
	private connectedListeners: (() => void)[] = [];
	/** Told whether browsers can use the AI, from Draft§erve Desktop's "aiStatus"
	 * (markdown/archive/69-ai-status-without-test-requests-plan.md, step 5). */
	private aiStatusListeners: ((status: AiStatus) => void)[] = [];
	/** Draft§erve Desktop's Text Selection Checker shortcut, from its last "desktopInfo". */
	private shortcut = '';
	/** Reads the text selected in the browser's window in front, for Draft§erve Desktop's
	 * "selectionQuery" (markdown/archive/48-memory-use-plan.md, C6). Set by the background. */
	private selectionReader: (() => Promise<SelectionRead>) | null = null;

	constructor(
		private readonly client: 'chrome' | 'firefox',
		/** Storage changed because of the hub: the background reloads what depends on these kinds. */
		private readonly applied: (kinds: string[]) => Promise<void>,
		/** Something unexpected, for Draft§erve's error log. */
		private readonly report: (what: string, details: Record<string, unknown>) => void,
	) {
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area !== 'local' || this.port == null || this.state !== 'connected') return;
			const kinds = this.kinds.filter((kind) => Object.keys(changes).some((k) => KINDS[kind]?.owns(k)));
			if (kinds.length === 0) return;
			// Some settings are saved in two writes (replacing the dictionary stores an empty list
			// first), so the end result is sent, a moment later.
			for (const k of kinds) this.pending.add(k);
			clearTimeout(this.sendTimer);
			this.sendTimer = setTimeout(() => {
				const due = [...this.pending];
				this.pending.clear();
				this.enqueue(() => this.sendLocalChanges(due));
			}, SEND_DELAY_MS);
		});
	}

	status(): HubStatus {
		return { state: this.state, kinds: [...this.kinds], ...(this.shortcut ? { shortcut: this.shortcut } : {}) };
	}

	/** Connect if the user allowed it. `now`: don't wait for the next retry. */
	async start(now = false): Promise<void> {
		if (this.port != null) return;
		this.starting = true;
		if (!(await chrome.permissions.contains({ permissions: ['nativeMessaging'] }))) {
			this.state = 'no-permission';
			this.settled();
			return;
		}
		if (now) this.fastTries = 0;
		this.retryWaitMs = await this.readRetryWait();
		clearTimeout(this.retry);
		this.connect();
	}

	/**
	 * @brief The wait between tries: RETRY_FIRST_MS, unless a test saved a shorter one (HUB_RETRY_TEST_KEY).
	 * A failed read is logged and gives RETRY_FIRST_MS.
	 * @return The wait in ms.
	 */
	private async readRetryWait(): Promise<number> {
		try {
			const { [HUB_RETRY_TEST_KEY]: ms } = await chrome.storage.local.get(HUB_RETRY_TEST_KEY);
			return typeof ms === 'number' && ms >= 100 && ms <= RETRY_FIRST_MS ? ms : RETRY_FIRST_MS;
		} catch (e) {
			this.report("Draft§erve couldn't read the wait between Draft§erve Desktop tries.", { error: String(e) });
			return RETRY_FIRST_MS;
		}
	}

	/** Run `listener` each time the connection to Draft§erve Desktop is made. */
	onConnected(listener: () => void): void {
		this.connectedListeners.push(listener);
	}

	/**
	 * @brief Run `listener` each time Draft§erve Desktop says whether browsers can use the AI (its "aiStatus" message:
	 * when the browser connects and when it changes; markdown/archive/69-ai-status-without-test-requests-plan.md, step 5).
	 * @param listener Gets the status.
	 */
	onAiStatus(listener: (status: AiStatus) => void): void {
		this.aiStatusListeners.push(listener);
	}

	/**
	 * @brief Gives Draft§erve Desktop's "aiStatus" to the listeners. A message that isn't one is logged.
	 * @param m The message.
	 */
	private aiStatus(m: Record<string, unknown>): void {
		if (typeof m.usable !== 'boolean') {
			this.report("Draft§erve Desktop sent an AI status that Draft§erve couldn't read.", { message: JSON.stringify(m) });
			return;
		}
		const status: AiStatus = m.usable
			? { usable: true }
			: { usable: false, error: typeof m.error === 'string' && m.error ? m.error : "The AI can't be used." };
		for (const listener of this.aiStatusListeners) {
			try {
				listener(status);
			} catch (e) {
				this.report("Draft§erve couldn't use Draft§erve Desktop's AI status.", { error: String(e) });
			}
		}
	}

	/** The connection is connected, or known not to be. */
	private settled(): void {
		this.starting = false;
		const waiters = this.settledWaiters;
		this.settledWaiters = [];
		for (const w of waiters) w();
	}

	/** While the connection is being set up, wait for it (at most CONNECT_WAIT_MS). */
	private whenSettled(): Promise<void> {
		if (!this.starting) return Promise.resolve();
		return new Promise((resolve) => {
			const timer = setTimeout(resolve, CONNECT_WAIT_MS);
			this.settledWaiters.push(() => {
				clearTimeout(timer);
				resolve();
			});
		});
	}

	private connect(): void {
		let port: chrome.runtime.Port;
		try {
			port = chrome.runtime.connectNative(DESKTOP_HOST);
		} catch (e) {
			this.report("Draft§erve couldn't open a connection to Draft§erve Desktop.", { error: String(e) });
			this.later('not-installed');
			return;
		}
		this.port = port;
		this.state = 'connecting';
		port.onMessage.addListener((m) => {
			// Answers to checks don't wait behind sync steps.
			if (isObject(m) && (m.type === 'checkResult' || m.type === 'cloudResult')) this.answered(m);
			// Draft§erve Desktop waits for this answer, so it doesn't wait behind sync steps either.
			else if (isObject(m) && m.type === 'selectionQuery') void this.answerSelection(m.id);
			else this.enqueue(() => this.receive(m));
		});
		port.onDisconnect.addListener(() => {
			// Reading lastError is what keeps Chrome from listing it as an error: a desktop app
			// that isn't installed or running is normal.
			const error = chrome.runtime.lastError?.message ?? '';
			if (this.port !== port) return;
			this.port = null;
			this.failWaiting('Draft§erve Desktop closed the connection.');
			this.later(/not found|not registered|no such native/i.test(error) ? 'not-installed' : 'not-running');
		});
		this.enqueue(async () => {
			const copy = await this.load();
			this.post({
				type: 'hello',
				client: this.client,
				id: copy.id,
				version: chrome.runtime.getManifest().version,
				name: this.browserName(),
				store: copy.store,
				cursors: copy.cursors,
			});
		});
	}

	/** The browser's own name, for the desktop app's list of devices. Chromium browsers name
	 * themselves in userAgentData; one not listed here is "Chrome-based browser". */
	private browserName(): string {
		if (this.client === 'firefox') return 'Firefox';
		const brands: { brand: string }[] = (navigator as any).userAgentData?.brands ?? [];
		const known = ['Microsoft Edge', 'Brave', 'Opera', 'Vivaldi', 'Google Chrome', 'Chromium'];
		const name = known.find((k) => brands.some((b) => b.brand === k));
		return name === 'Microsoft Edge' ? 'Edge' : name === 'Google Chrome' ? 'Chrome' : (name ?? 'Chrome-based browser');
	}

	/** Ask Draft§erve Desktop to check the text selected in the window in front: the "Draft§erve Tools"
	 * right-click item (markdown/archive/45-text-selection-checker-fixes-plan.md, parts D and 3). `editable`: whether the
	 * selection is in an editable field, when the browser says. `tool`: "thesaurus" or "rephrase" opens that tool
	 * instead (markdown/58-thesaurus-and-rephrase-plan.md, step 4), and so do "spelling" and "chat"
	 * (markdown/archive/67-inspiring-spelling-chat-plan.md, step 4); none is the check, so its message stays the same.
	 * False if it isn't connected. */
	checkSelection(editable?: boolean, tool?: 'thesaurus' | 'rephrase' | 'spelling' | 'chat'): boolean {
		return (
			this.state === 'connected' &&
			this.post({ type: 'checkSelection', ...(typeof editable === 'boolean' ? { editable } : {}), ...(tool ? { tool } : {}) })
		);
	}

	/** Sets how the browser's selected text is read for Draft§erve Desktop's "selectionQuery"
	 * (markdown/archive/48-memory-use-plan.md, C6). */
	setSelectionReader(read: () => Promise<SelectionRead>): void {
		this.selectionReader = read;
	}

	/** Answers Draft§erve Desktop's "selectionQuery": the selected text and whether it can be changed, or why
	 * it can't be read. Draft§erve Desktop uses no UI Automation and no clipboard for browsers, so this is
	 * how its Text Selection Checker reads them. A failure is answered and recorded, not hidden. */
	private async answerSelection(id: unknown): Promise<void> {
		const answer: Record<string, unknown> = { type: 'selectionAnswer', id: String(id ?? '') };
		try {
			if (this.selectionReader == null) answer.error = "the Draft§erve extension isn't ready yet. Try again in a moment.";
			else {
				const read = await this.selectionReader();
				if (read.error) answer.error = read.error;
				else {
					answer.text = read.text ?? '';
					if (typeof read.editable === 'boolean') answer.editable = read.editable;
				}
			}
		} catch (e) {
			answer.error = `the Draft§erve extension couldn't read the selected text: ${String(e)}`;
			this.report("Draft§erve couldn't read the selected text for Draft§erve Desktop.", { error: String(e) });
		}
		this.post(answer);
	}


	/** Ask Draft§erve Desktop's checkers about `text`: spelling (markdown/archive/20-central-checking-plan.md).
	 * Answers at once with an error when the desktop app isn't connected. */
	async check(text: string): Promise<CheckAnswer> {
		const m = await this.request({ type: 'check', text }, CHECK_TIMEOUT_MS, "Draft§erve Desktop didn't answer the check in time.", () => this.notConnected());
		if ('error' in m && typeof m.error === 'string') return { error: m.error };
		const r = m as Record<string, unknown>;
		const findings = (Array.isArray(r.findings) ? (r.findings as unknown[]) : [])
			.filter(
				(f): f is Record<string, unknown> =>
					isObject(f) && typeof f.start === 'number' && typeof f.end === 'number' && f.start >= 0 && f.end >= f.start,
			)
			.map((f) => ({
				start: f.start as number,
				end: f.end as number,
				word: typeof f.word === 'string' ? f.word : '',
				suggestions: strings(f.suggestions),
				kind: typeof f.kind === 'string' ? f.kind : 'Grammar',
				message: typeof f.message === 'string' ? f.message : '',
				checker: typeof f.checker === 'string' ? f.checker : '',
				...(typeof f.confidence === 'number' ? { confidence: f.confidence } : {}),
			}));
		return { findings, ...(typeof r.note === 'string' ? { note: r.note } : {}) };
	}

	/** Ask Draft§erve Desktop's cloud AI about one sentence (the body the proxy's /v1/proofread
	 * takes; markdown/archive/15-cloud-and-retest-plan.md). No body: only whether cloud AI can be used now. */
	async cloudCheck(body?: object): Promise<CloudAnswer> {
		// "Can it be used?" (no body) now asks the AI itself (Desktop's connection Test), so it gets
		// the cloud's time limit too.
		const m = await this.request(
			{ type: 'cloudCheck', ...(body ? { body } : {}) },
			CLOUD_TIMEOUT_MS,
			"Draft§erve Desktop's cloud AI didn't answer in time.",
			() => this.notConnected().replace('checking', 'cloud AI'),
		);
		if ('error' in m && typeof m.error === 'string') return { error: m.error, oneRequest: (m as Record<string, unknown>).oneRequest === true };
		const lints = (m as Record<string, unknown>).lints;
		return { lints: Array.isArray(lints) ? (lints as ProxyLint[]) : [] };
	}

	/** One request to the desktop app and its answer (matched by id). */
	private async request(
		message: Record<string, unknown>,
		timeoutMs: number,
		timeoutText: string,
		notConnected: () => string,
	): Promise<Record<string, unknown> | { error: string }> {
		await this.whenSettled();
		if (this.state !== 'connected') return { error: notConnected() };
		const id = crypto.randomUUID();
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				this.waiting.delete(id);
				resolve({ error: timeoutText });
			}, timeoutMs);
			this.waiting.set(id, (answer) => {
				clearTimeout(timer);
				resolve(answer);
			});
			if (!this.post({ ...message, id })) {
				this.waiting.delete(id);
				clearTimeout(timer);
				resolve({ error: notConnected() });
			}
		});
	}

	private notConnected(): string {
		return this.state === 'no-permission'
			? "This browser isn't connected to Draft§erve Desktop, so checking can't run."
			: this.state === 'not-installed'
				? "Draft§erve Desktop isn't installed, so checking can't run."
				: this.state === 'paused'
					? "Draft§erve Desktop isn't answering, so checks that need it are paused. Click Check again in the toolbar panel or in Settings."
					: "Draft§erve Desktop isn't running, so checking can't run.";
	}

	private answered(m: Record<string, unknown>): void {
		const id = typeof m.id === 'string' ? m.id : '';
		const done = this.waiting.get(id);
		if (!done) return; // too late: it was given up
		this.waiting.delete(id);
		done(m);
	}

	private failWaiting(error: string): void {
		const waiting = [...this.waiting.values()];
		this.waiting.clear();
		for (const done of waiting) done({ error });
	}

	/**
	 * @brief Not connected: try again in RETRY_FIRST_MS, at most RETRY_FAST_TRIES times. After that, stop
	 * and set the state to 'paused'; only start(true) ("Check again") tries again
	 * (markdown/archive/71-packed-installs-and-default-off-plan.md, step 3). The pause is logged once.
	 * @param state Why this try failed.
	 */
	private later(state: HubState): void {
		this.kinds = [];
		clearTimeout(this.retry);
		this.retry = undefined;
		if (this.fastTries < RETRY_FAST_TRIES) {
			this.fastTries++;
			this.state = state;
			this.retry = setTimeout(() => {
				this.start().catch((e) => this.report("Draft§erve couldn't try Draft§erve Desktop again.", { error: String(e) }));
			}, this.retryWaitMs);
		} else {
			this.state = 'paused';
			this.report('Draft§erve Desktop did not answer, so Draft§erve stopped trying. Click Check again to try again.', {
				lastState: state,
				tries: RETRY_FAST_TRIES,
			});
		}
		this.settled();
	}

	/** False if the port closed meanwhile (onDisconnect handles it). */
	private post(message: object): boolean {
		if (this.port == null) return false;
		try {
			this.port.postMessage(message);
			return true;
		} catch {
			return false;
		}
	}

	private enqueue(step: () => Promise<void>): void {
		this.queue = this.queue.then(step).catch((e) => {
			this.report('Draft§erve Desktop sync failed for one step. It carries on with the next one.', {
				error: String(e),
			});
		});
	}

	private async load(): Promise<HubCopy> {
		const saved = (await chrome.storage.local.get(HUB_COPY_KEY))[HUB_COPY_KEY];
		if (isObject(saved) && typeof saved.id === 'string') {
			return {
				id: saved.id,
				store: typeof saved.store === 'string' ? saved.store : undefined,
				cursors: isObject(saved.cursors) ? (saved.cursors as Record<string, number>) : {},
				mirror: isObject(saved.mirror) ? (saved.mirror as Record<string, HubMap>) : {},
			};
		}
		const copy: HubCopy = { id: `${this.client}-${crypto.randomUUID()}`, cursors: {}, mirror: {} };
		await this.save(copy);
		return copy;
	}

	private async save(copy: HubCopy): Promise<void> {
		await chrome.storage.local.set({ [HUB_COPY_KEY]: copy });
	}

	private async receive(m: unknown): Promise<void> {
		if (!isObject(m)) return;
		if (m.type === 'welcome') await this.welcome(m);
		else if (m.type === 'desktopInfo') this.shortcut = typeof m.shortcut === 'string' ? m.shortcut : '';
		else if (m.type === 'aiStatus') this.aiStatus(m);
		else if (m.type === 'changes') await this.applyChanges(m);
	}

	private async welcome(w: Record<string, unknown>): Promise<void> {
		const copy = await this.load();
		const store = String(w.store ?? '');
		if (copy.store !== store) {
			copy.cursors = {};
			copy.mirror = {};
		}
		copy.store = store;
		this.kinds = strings(w.kinds).filter((k) => KINDS[k]);
		for (const k of Object.keys(copy.cursors)) if (!this.kinds.includes(k)) delete copy.cursors[k];
		for (const k of Object.keys(copy.mirror)) if (!this.kinds.includes(k)) delete copy.mirror[k];

		const all = await chrome.storage.local.get(null);
		const asked = strings(w.snapshot).filter((k) => this.kinds.includes(k));
		const snapshot: Record<string, HubMap> = {};
		const changes: Change[] = [];
		const now = Date.now();
		for (const kind of this.kinds) {
			const current = KINDS[kind].read(all);
			if (asked.includes(kind)) snapshot[kind] = current;
			else changes.push(...diff(kind, copy.mirror[kind] ?? {}, current, now));
			copy.mirror[kind] = current;
		}
		// The mirror is kept only once the hub has the changes; otherwise they're found again next time.
		if (!this.post({ type: 'sync', snapshot, changes })) return;
		await this.save(copy);
		this.state = 'connected';
		this.fastTries = 0;
		this.settled();
		for (const listener of this.connectedListeners) listener();
	}

	private async applyChanges(m: Record<string, unknown>): Promise<void> {
		const changes = (Array.isArray(m.changes) ? m.changes : []).filter(
			(c): c is Change => isObject(c) && typeof c.kind === 'string' && typeof c.key === 'string' && KINDS[c.kind] != null,
		);
		const copy = await this.load();
		const all = await chrome.storage.local.get(null);
		const kinds = [...new Set(changes.map((c) => c.kind))];
		const set: Storage = {};
		const remove: string[] = [];
		const own: [string, Set<string>][] = [];
		for (const kind of kinds) {
			const map = KINDS[kind].read(all);
			const mirror = { ...(copy.mirror[kind] ?? {}) };
			for (const c of changes.filter((c) => c.kind === kind)) {
				if (c.deleted) {
					delete map[c.key];
					delete mirror[c.key];
				} else if (c.value !== undefined && c.value !== null) {
					map[c.key] = c.value;
					mirror[c.key] = c.value;
				}
			}
			copy.mirror[kind] = mirror;
			if (KINDS[kind].apply) {
				own.push([kind, new Set(changes.filter((c) => c.kind === kind && c.deleted).map((c) => c.key))]);
				continue;
			}
			const w = KINDS[kind].write(map, all);
			Object.assign(set, w.set);
			remove.push(...w.remove);
		}
		if (isObject(m.cursors)) {
			for (const [k, v] of Object.entries(m.cursors)) if (typeof v === 'number') copy.cursors[k] = v;
		}
		// The mirror first: the storage writes below then match it and aren't sent back.
		await this.save(copy);
		if (remove.length > 0) await chrome.storage.local.remove(remove);
		if (Object.keys(set).length > 0) await chrome.storage.local.set(set);
		for (const [kind, removed] of own) await KINDS[kind].apply?.(removed);
		if (kinds.length > 0) await this.applied(kinds);
	}

	private async sendLocalChanges(kinds: string[]): Promise<void> {
		const copy = await this.load();
		const all = await chrome.storage.local.get(null);
		const changes: Change[] = [];
		const now = Date.now();
		for (const kind of kinds) {
			const current = KINDS[kind].read(all);
			changes.push(...diff(kind, copy.mirror[kind] ?? {}, current, now));
			copy.mirror[kind] = current;
		}
		if (changes.length === 0) return;
		if (this.post({ type: 'changes', changes })) await this.save(copy);
	}
}
