/**
 * Draft§erve: the toolbar icon is gray on a tab whose site Draft§erve is turned off for, and on a page
 * it can't check (the toolbar panel's "Can't check this page": browser pages and extension stores).
 * Its hover text says which (reminderBadge.ts). The gray icons are made once by the build
 * (offIcons.ts); this only chooses which files each tab shows.
 *
 * A browser resets a tab's icon when a new page loads in it, so the icon is set again after every
 * load, and for every tab when a site setting or the default changes (here, or through the hub).
 */

import { appendError } from '../errorLog';
import { blockedReason } from '../popup/tabSnapshot';
import { setTabOff } from './reminderBadge';

const ON_ICON = { '16': 'icons/icon-16.png', '32': 'icons/icon-32.png' };
const OFF_ICON = { '16': 'icons/icon-off-16.png', '32': 'icons/icon-off-32.png' };

/**
 * @brief Why Draft§erve isn't checking a page, as the toolbar panel would say it, or undefined if it is.
 * @param url The tab's address.
 * @param enabledFor Whether Draft§erve is on for a host name.
 * @return "Can't check this page", "Off for this site" or undefined.
 */
async function whyOff(url: string | undefined, enabledFor: (domain: string) => Promise<boolean>): Promise<string | undefined> {
	// The same test as the panel's (popup/siteStatus.ts), so the icon and the panel agree.
	if (blockedReason(url) !== '') return "Can't check this page";
	// blockedReason has read the address, so it parses; a local file has no host name, as in the panel.
	return (await enabledFor(new URL(url!).hostname)) ? undefined : 'Off for this site';
}

/**
 * @brief Starts keeping every tab's toolbar icon in step with its site's setting.
 * @param enabledFor Whether Draft§erve is on for a host name (background/index.ts).
 */
export function startSiteIcon(enabledFor: (domain: string) => Promise<boolean>): void {
	/** @brief Shows one tab's icon and hover text for its site's setting. */
	const update = async (tabId: number, url: string | undefined): Promise<void> => {
		try {
			const why = await whyOff(url, enabledFor);
			// With a callback that reads chrome.runtime.lastError: Chrome's setIcon also reports a failure (a tab
			// closed meanwhile: "No tab with id") as an unchecked lastError, listed as the extension's error, even
			// when its promise is caught (user's report, 2026-11-09). The failure still reaches the catch below.
			await new Promise<void>((resolve, reject) => {
				chrome.action.setIcon({ tabId, path: why ? OFF_ICON : ON_ICON }, () => {
					const error = chrome.runtime.lastError?.message;
					if (error) reject(new Error(error));
					else resolve();
				});
			});
			setTabOff(tabId, why);
		} catch (e) {
			// A tab closed meanwhile has nothing to show; anything else goes to the error log.
			const stillOpen = await chrome.tabs.get(tabId).then(
				() => true,
				() => false,
			);
			if (stillOpen) {
				await appendError({
					what: "Draft§erve couldn't show whether it's off for this tab's site on the toolbar icon.",
					details: { url, error: String(e) },
				});
			}
		}
	};

	/** @brief Shows every open tab's icon. */
	const updateAll = async (): Promise<void> => {
		try {
			for (const tab of await chrome.tabs.query({})) if (tab.id != null) await update(tab.id, tab.url);
		} catch (e) {
			await appendError({ what: "Draft§erve couldn't list the open tabs to update the toolbar icon.", details: { error: String(e) } });
		}
	};

	chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
		if (change.url !== undefined || change.status === 'loading' || change.status === 'complete') void update(tabId, tab.url);
	});
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area !== 'local') return;
		if (Object.keys(changes).some((k) => k.startsWith('domainStatus ') || k === 'defaultEnable')) void updateAll();
	});
	void updateAll();
}
