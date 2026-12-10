/**
 * Draft§erve: after an update (or install), pages opened before it have no working Draft§erve
 * (markdown/archive/15-cloud-and-retest-plan.md, A). After an update, the new copy is put into each open page
 * where Draft§erve runs (markdown/archive/24-page-swap-retest-plan.md). Only failures go to the error log as an
 * "Update trace" (markdown/archive/34-error-log-cleanup-plan.md). A page that still doesn't answer with the new
 * version gets the toolbar "i" (a notice). Reloading the page also clears it (reminderBadge.ts forgets a tab's list when it
 * loads again).
 */

import { appendError } from '../errorLog';
import { blockedReason, pingTab } from '../popup/tabSnapshot';
import { setTabNotices } from './reminderBadge';

/** The toolbar "!" (an error) for a page where Draft§erve should run but doesn't answer (the user, 2026-10-26). */
export const NOT_RUNNING_TEXT = "Draft§erve isn't running on this page. Reload it.";
/** The toolbar "i" (a notice) for a page opened before an update (the user, 2026-10-28). */
export const UPDATED_TEXT = "Draft§erve was updated and isn't checking this page. Reload the page or restart your browser.";
/** How long a page that finished loading gets for Draft§erve to start before it's asked. */
const START_MS = 3_000;
/** How long a page gets for the new copy to start after it's put in. */
const SWAP_SETTLE_MS = 3_000;
/** How long a page gets to answer "which version are you?". */
const ASK_MS = 1_000;

/** Whether this tab's page should have Draft§erve: a web page, not one the browser keeps
 * extensions off, on a site where it's on. */
async function shouldRun(t: chrome.tabs.Tab, enabledFor: (domain: string) => Promise<boolean>): Promise<boolean> {
	if (t.id == null || !t.url || blockedReason(t.url) !== '') return false;
	const url = new URL(t.url);
	return url.protocol !== 'file:' && (await enabledFor(url.hostname));
}

/** After each page finishes loading, ask it whether Draft§erve is running; one that should have it
 * and doesn't answer gets the toolbar "!" (NOT_RUNNING_TEXT). Its own report, when Draft§erve
 * does start there, replaces it. */
export function watchPagesNotRunning(enabledFor: (domain: string) => Promise<boolean>): void {
	chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
		if (change.status !== 'complete') return;
		setTimeout(async () => {
			try {
				const now = await chrome.tabs.get(tabId);
				if (now.status !== 'complete' || now.url !== tab.url || !(await shouldRun(now, enabledFor))) return;
				if ((await pingTab(tabId)) !== '') setTabNotices(tabId, [NOT_RUNNING_TEXT], 'error');
			} catch {
				// The tab closed meanwhile.
			}
		}, START_MS);
	});
}

/** Which version of Draft§erve answers in this tab, or why none did. */
async function askVersion(tabId: number): Promise<{ version?: string; error?: string }> {
	const answer = chrome.tabs
		.sendMessage(tabId, { kind: 'draftservePing' }, { frameId: 0 })
		.then((r) =>
			r?.running === true
				? { version: typeof r.version === 'string' ? r.version : 'older than 0.12.2 (no version in its answer)' }
				: { error: `Unexpected answer: ${JSON.stringify(r)}` },
		)
		.catch((e) => ({ error: `No answer: ${e?.message ?? e}` }));
	const timeout = new Promise<{ error: string }>((resolve) =>
		setTimeout(() => resolve({ error: `No answer within ${ASK_MS} ms.` }), ASK_MS),
	);
	return Promise.race([answer, timeout]);
}

/** Why this tab is left out of the swap, or '' to put the new copy in. */
async function swapSkipReason(
	t: chrome.tabs.Tab,
	enabledFor: (domain: string) => Promise<boolean>,
): Promise<string> {
	if (t.id == null) return 'no tab id';
	const blocked = blockedReason(t.url);
	if (blocked) return `browser page or blocked address (${blocked})`;
	const url = new URL(t.url!);
	if (url.protocol === 'file:') return 'a file on this computer';
	if (!(await enabledFor(url.hostname))) return 'Draft§erve is off for this site';
	if (t.discarded) return 'asleep (the browser reloads it, with Draft§erve, when it is opened)';
	if (t.status !== 'complete') return `still loading (status ${t.status}); it gets Draft§erve when it finishes`;
	return '';
}

/** The site's name for the log: enough to tell tabs apart, without the rest of the address. */
function siteOf(t: chrome.tabs.Tab): string {
	try {
		return t.url ? new URL(t.url).host || t.url.split(':')[0] : 'unknown';
	} catch {
		return 'unreadable address';
	}
}

/** After an update: put the new content script into each open page where Draft§erve runs
 * (markdown/archive/24-page-swap-retest-plan.md). Each step goes to the error log as an "Update trace": one
 * entry for the update, one per tab. A page that still doesn't answer with the new version after
 * SWAP_SETTLE_MS gets the toolbar "i" (UPDATED_TEXT). */
export async function swapOpenPages(
	previousVersion: string | undefined,
	enabledFor: (domain: string) => Promise<boolean>,
): Promise<void> {
	const version = chrome.runtime.getManifest().version;
	// A reload without a new version (Firefox reports one when the add-on is reloaded): the open
	// pages already have this version, so there's nothing to do.
	if (previousVersion === version) return;
	const label = `Update trace: ${previousVersion ?? '?'} → ${version}`;
	const files = chrome.runtime.getManifest().content_scripts?.flatMap((c) => c.js ?? []) ?? [];
	const css = chrome.runtime.getManifest().content_scripts?.flatMap((c) => c.css ?? []) ?? [];
	let tabs: chrome.tabs.Tab[] = [];
	try {
		tabs = await chrome.tabs.query({});
	} catch (e) {
		await appendError({ what: `${label}: the open tabs couldn't be listed.`, details: { error: String(e) } });
		return;
	}
	// What the update had to work with, added to a failed tab's entry (successes aren't logged).
	const update = {
		msSinceBackgroundStart: Math.round(performance.now()),
		tabs: tabs.length,
		scriptFiles: files,
		cssFiles: css,
		canInject: typeof chrome.scripting?.executeScript === 'function',
		browser: navigator.userAgent,
	};

	await Promise.all(
		tabs.map(async (t) => {
			const details: Record<string, unknown> = { tab: t.id, site: siteOf(t), status: t.status };
			try {
				const skip = await swapSkipReason(t, enabledFor);
				// Skipped for a reason (a browser page, a site turned off, a tab asleep): nothing to log.
				if (skip) return;
				const tabId = t.id!;
				const before = await askVersion(tabId);
				details.before = before;
				if (before.version === version) {
					details.result = 'already has the new version (the browser put it in)';
				} else {
					try {
						// Tells the new copy it was put in by this swap, not by the browser.
						await chrome.scripting.executeScript({
							target: { tabId, allFrames: true },
							func: () => {
								(globalThis as { draftserveSwap?: boolean }).draftserveSwap = true;
							},
						});
						if (css.length > 0) await chrome.scripting.insertCSS({ target: { tabId, allFrames: true }, files: css });
						const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
						details.injected = { frames: results.length };
					} catch (e) {
						details.injected = { error: e instanceof Error ? e.message : String(e) };
					}
					await new Promise((resolve) => setTimeout(resolve, SWAP_SETTLE_MS));
					const after = await askVersion(tabId);
					details.after = after;
					details.result = after.version === version ? 'swapped' : 'NOT swapped';
				}
				if (details.result === 'NOT swapped') {
					setTabNotices(tabId, [UPDATED_TEXT]);
					await appendError({ what: `${label}: tab NOT swapped.`, page: siteOf(t), details: { ...details, update } });
				}
			} catch (e) {
				details.error = e instanceof Error ? e.message : String(e);
				await appendError({ what: `${label}: tab failed.`, page: siteOf(t), details: { ...details, update } });
			}
		}),
	);
}

/** After an install: each open page where Draft§erve should run and doesn't answer gets the
 * toolbar "i" (UPDATED_TEXT). */
export async function markPagesToReload(enabledFor: (domain: string) => Promise<boolean>): Promise<void> {
	const tabs = await chrome.tabs.query({});
	await Promise.all(
		tabs.map(async (t) => {
			try {
				if (t.id == null || t.status !== 'complete' || !(await shouldRun(t, enabledFor))) return;
				if ((await pingTab(t.id)) === '') return;
				setTabNotices(t.id, [UPDATED_TEXT]);
			} catch {
				// The tab closed meanwhile.
			}
		}),
	);
}

