/**
 * Draft§erve: what the rest of the browser looked like when Draft§erve wasn't running on a page,
 * for the error log. Every tab of this profile, in every window (virtual desktops included), is
 * asked whether Draft§erve is there. Only each tab's host is kept, never its path or title, so the
 * log stays safe to send to support.
 */

const PING_MS = 1000;

/** Ask a tab whether Draft§erve's content script is there: '' means it is, otherwise why not. */
export function pingTab(tabId: number): Promise<string> {
	const answer = chrome.tabs
		.sendMessage(tabId, { kind: 'draftservePing' })
		.then((r) => (r?.running === true ? '' : `Unexpected answer: ${JSON.stringify(r)}`))
		.catch((e) => `The page didn't answer: ${e?.message ?? e}`);
	const timeout = new Promise<string>((resolve) =>
		setTimeout(() => resolve('The page gave no answer within 1 second.'), PING_MS),
	);
	return Promise.race([answer, timeout]);
}

/** Why no extension can run on this address, or '' when one can. */
export function blockedReason(address: string | undefined): string {
	if (!address) return 'no address';
	try {
		const url = new URL(address);
		if (!['http:', 'https:', 'file:'].includes(url.protocol)) return url.protocol;
		// Browsers also block extensions on their extension stores.
		if (/^(chromewebstore\.google\.com|chrome\.google\.com|addons\.mozilla\.org|microsoftedge\.microsoft\.com)$/.test(url.hostname)) {
			return url.hostname;
		}
		// A PDF opens in the browser's own viewer, where no extension can run
		// (markdown/archive/34-error-log-cleanup-plan.md).
		if (/\.pdf$/i.test(url.pathname)) return 'pdf viewer';
		return '';
	} catch {
		return 'unreadable address';
	}
}

function hostOf(address: string | undefined): string {
	try {
		const url = new URL(address ?? '');
		return url.protocol === 'file:' ? 'file' : url.host;
	} catch {
		return '';
	}
}

/** A short name for a ping's answer. */
function answerName(problem: string): string {
	if (problem === '') return 'running';
	if (problem.includes('Receiving end does not exist')) return 'no script';
	if (problem.includes('within 1 second')) return 'no answer in 1 s';
	return problem;
}

/** The browser's name and version, e.g. "Google Chrome 141.0.7390.55". */
async function browserVersion(): Promise<string> {
	// userAgentData isn't in every browser (Firefox) or in TypeScript's DOM types yet.
	const uaData = (navigator as Navigator & { userAgentData?: any }).userAgentData;
	try {
		const high = await uaData?.getHighEntropyValues?.(['fullVersionList']);
		const brands: { brand: string; version: string }[] = high?.fullVersionList ?? uaData?.brands ?? [];
		const named = brands.filter((b) => !/Not.A.Brand|Chromium/i.test(b.brand));
		const pick = named[0] ?? brands[0];
		if (pick) return `${pick.brand} ${pick.version}`;
	} catch {
		// Fall back to the user agent below.
	}
	return navigator.userAgent;
}

/** Everything the error log gets about the other tabs and windows. */
export async function browserSnapshot(checkedTabId: number): Promise<Record<string, unknown>> {
	const [tabs, windows, browser] = await Promise.all([
		chrome.tabs.query({}),
		chrome.windows.getAll(),
		browserVersion(),
	]);

	const tabRows = await Promise.all(
		tabs.map(async (t) => {
			const blocked = blockedReason(t.url);
			// The checked tab's answer is already known; asking again would only repeat it.
			const answer = blocked
				? `browser page (${blocked})`
				: t.id === checkedTabId
					? 'checked tab'
					: answerName(t.id == null ? 'no tab id' : await pingTab(t.id));
			return {
				window: t.windowId,
				...(t.id === checkedTabId ? { checked: true } : {}),
				host: hostOf(t.url),
				status: t.status,
				...(t.discarded ? { discarded: true } : {}),
				// `frozen` is Chrome 132 and later.
				...((t as chrome.tabs.Tab & { frozen?: boolean }).frozen ? { frozen: true } : {}),
				answer,
			};
		}),
	);

	const count = (a: string) => tabRows.filter((r) => r.answer === a).length;
	return {
		browser,
		summary: {
			tabs: tabRows.length,
			running: count('running'),
			noScript: count('no script'),
			noAnswer: count('no answer in 1 s'),
			browserPages: tabRows.filter((r) => r.answer.startsWith('browser page')).length,
		},
		windows: windows.map((w) => ({ window: w.id, state: w.state, focused: w.focused })),
		tabs: tabRows,
	};
}
