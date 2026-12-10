/**
 * Draft§erve: a badge on the toolbar icon while there is something to know, so a setting changed
 * because of another checker (or the check log being on) isn't forgotten. Hovering the icon lists them.
 *
 * - Notices (known situations that Draft§erve handles: a new version, the check log on, another
 *   checker, "updated, reload this page"): a blue "i", listed with ℹ.
 * - Errors (a page that should run and doesn't, with no known cause): an orange "!", listed with ⚠.
 *   An error on the tab wins over its notices (user, 2026-11-02, markdown/archive/35-notices-and-selection-window-plan.md).
 *
 * Each tab's page reports its own list (contentScript/notices.ts). The check log applies
 * everywhere, so it also shows on pages where Draft§erve isn't running.
 */

import { appendError } from '../errorLog';

const CHECK_LOG_KEY = 'checkLogEnabled';
/** @brief The badge for errors. */
const ERROR_BADGE = { text: '!', color: '#f0a020' };
/** @brief The badge for notices: a strong blue, so it is noticed. */
const NOTICE_BADGE = { text: 'i', color: '#1a5fd0' };
const TITLE = 'Draft§erve';

/**
 * @brief The hover text's first line, the same in every browser (user, 2026-11-09): the name, the version and,
 * for a tab, whether Draft§erve checks it, as Draft§erve Desktop's tray icon shows its version and state.
 * Chrome adds its own line below ("Has access to this site"); an extension can't change that.
 * @param tabId The tab, or undefined for the default, which shows the version only.
 * @return For example "Draft§erve 0.14.7: checking this site".
 */
function firstLine(tabId?: number): string {
	let name = TITLE;
	try {
		name = `${TITLE} ${chrome.runtime.getManifest().version}`;
	} catch (e) {
		console.error("Draft§erve couldn't read its version for the toolbar icon's hover text:", e);
	}
	if (tabId == null) return name;
	const off = offTabs.get(tabId);
	const state = off ? off.charAt(0).toLowerCase() + off.slice(1) : 'checking this site';
	return `${name}: ${state}`;
}

const tabs = new Map<number, string[]>();
let global: string[] = [];
/** Draft§erve: tabs where Draft§erve isn't checking (siteIcon.ts), and why, for their hover text:
 * "Off for this site" or "Can't check this page". */
const offTabs = new Map<number, string>();
/** Draft§erve: tabs whose own report is an error, not a notice (setTabNotices). */
const errorTabs = new Set<number>();

async function readGlobal(): Promise<void> {
	const s = await chrome.storage.local.get({ [CHECK_LOG_KEY]: false });
	global = [];
	if (s[CHECK_LOG_KEY] === true) global.push('Check log is on');
}

/**
 * @brief Shows the badge and hover text for everything that applies to a tab (or, without a tab, the default).
 * @param texts What applies: the notices that apply everywhere, then the tab's own report.
 * @param tabId The tab, or undefined for the default.
 */
function show(texts: string[], tabId?: number): void {
	try {
		const unique = [...new Set(texts)];
		const target = tabId == null ? {} : { tabId };
		// Only a tab's own report can be an error; the reminders that apply everywhere are notices.
		const errors = tabId != null && errorTabs.has(tabId) ? (tabs.get(tabId) ?? []) : [];
		const badge = errors.length > 0 ? ERROR_BADGE : NOTICE_BADGE;
		chrome.action.setBadgeText({ ...target, text: unique.length > 0 ? badge.text : '' }).catch(() => {});
		chrome.action.setBadgeBackgroundColor({ ...target, color: badge.color }).catch(() => {});
		// White letters on either color (older browsers without this keep their own choice).
		chrome.action.setBadgeTextColor?.({ ...target, color: '#ffffff' })?.catch(() => {});
		chrome.action
			.setTitle({
				...target,
				title: [
					firstLine(tabId),
					...unique.map((t) => `${errors.includes(t) ? '⚠' : 'ℹ'} ${t}`),
				].join('\n'),
			})
			.catch(() => {});
	} catch (e) {
		void appendError({ what: "Draft§erve couldn't show its badge on the toolbar icon.", details: { tabId, error: String(e) } });
	}
}

function showAll(): void {
	show(global);
	for (const tabId of new Set([...tabs.keys(), ...offTabs.keys()])) show([...global, ...(tabs.get(tabId) ?? [])], tabId);
}

/** Draft§erve: notes why the tab isn't checked (undefined: it is), and shows the hover text again (a
 * new page in the tab resets it, so siteIcon.ts calls this after every page load). */
export function setTabOff(tabId: number, why: string | undefined): void {
	if (why) offTabs.set(tabId, why);
	else offTabs.delete(tabId);
	show([...global, ...(tabs.get(tabId) ?? [])], tabId);
}

/** Draft§erve: the tab's own notices (what the page or the background reported), for deciding
 * whether a page not running is already explained (background/index.ts). */
export function tabNotices(tabId: number): readonly string[] {
	return tabs.get(tabId) ?? [];
}

/**
 * @brief Sets a tab's own report and shows it.
 * @param tabId The tab.
 * @param texts What the page or the background reports for it.
 * @param kind 'error' for a failure with no known cause (the orange "!"); otherwise notices (the blue "i").
 */
export function setTabNotices(tabId: number, texts: string[], kind: 'notice' | 'error' = 'notice'): void {
	tabs.set(tabId, texts);
	if (kind === 'error') errorTabs.add(tabId);
	else errorTabs.delete(tabId);
	show([...global, ...texts], tabId);
}

chrome.tabs.onRemoved.addListener((tabId) => {
	tabs.delete(tabId);
	errorTabs.delete(tabId);
	offTabs.delete(tabId);
});
// A new page in the tab (or the same one reloaded) reports again; until then, and if it never
// loads (the site isn't answering), show only what applies everywhere.
chrome.tabs.onUpdated.addListener((tabId, change) => {
	if (change.status !== 'loading' || !tabs.has(tabId)) return;
	tabs.delete(tabId);
	errorTabs.delete(tabId);
	show(global, tabId);
});
chrome.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return;
	if (CHECK_LOG_KEY in changes) refreshGlobal();
});
refreshGlobal();

/** Draft§erve: read the reminders that apply everywhere and show them. A failed read goes to the
 * error log (it used to go uncaught, which Chrome lists as the extension's error). */
function refreshGlobal(): void {
	readGlobal().then(showAll, (e) =>
		appendError({ what: "Draft§erve couldn't read whether the check log is on.", details: { error: String(e) } }),
	);
}

/** Draft§erve: remove what removed features stored. A failure goes to the error log; the keys
 * are removed on a later start. */
function removeOld(keys: string[], why: string): void {
	chrome.storage.local.remove(keys).catch((e) =>
		appendError({ what: `Draft§erve couldn't remove old settings (${why}).`, details: { keys, error: String(e) } }),
	);
}
// The "hide the browser's squiggles" setting was removed in 0.4.2.
removeOld(['hideNativeSpellcheck'], 'removed in 0.4.2');
// Settings of features removed in 0.4.6 (rule packs, review requests, report-a-problem, activation key, hotkey).
removeOld(['weirpacks', 'installedOn', 'reviewed', 'reportTabId', 'activationKey', 'hotkey'], 'removed in 0.4.6');
