/**
 * @file siteSettings.ts
 * @brief Settings kept in this browser's storage (markdown/archive/38-own-code-plan.md): the typing pause,
 * whether Draft§erve is on for each site and for sites without a setting, and the personal
 * dictionary.
 *
 * Storage keys (unchanged, so settings carry over): `delay`, `editPause` (0.14.11), `defaultEnable`,
 * `domainStatus <site>` (true or false) and `userDictionary`.
 */

/** @brief The typing pause before checking when none is set, in ms (the user's choice, 2026-09-26). */
export const DEFAULT_DELAY_MS = 1500;

/** @brief The storage key of a site's on/off setting. */
export const siteKey = (site: string): string => `domainStatus ${site}`;

/**
 * @brief The names a site's setting may be saved under: the name itself, and without "www.".
 * @param site The site's host name.
 */
function namesOf(site: string): string[] {
	const bare = site.replace(/^www\./, '');
	return bare === site ? [site] : [site, bare];
}

/** @brief The typing pause before checking, in ms (a bad stored value counts as none). */
export async function getDelay(): Promise<number> {
	const { delay } = await chrome.storage.local.get({ delay: DEFAULT_DELAY_MS });
	return typeof delay === 'number' && Number.isFinite(delay) && delay >= 0 ? delay : 0;
}

/**
 * @brief Saves the typing pause.
 * @param delay In ms; rounded down, and never below 0.
 */
export async function setDelay(delay: number): Promise<void> {
	await chrome.storage.local.set({ delay: Number.isFinite(delay) ? Math.max(0, Math.trunc(delay)) : 0 });
}

/** @brief The editing pause when none is set, in ms: how long no new check starts after the writer
 * accepts or ignores a fix (markdown/archive/50-editing-pause-plan.md). */
export const DEFAULT_EDIT_PAUSE_MS = 5000;

/**
 * @brief The editing pause, in ms (a bad stored value counts as the default).
 * @return The pause in ms.
 */
export async function getEditPause(): Promise<number> {
	try {
		const { editPause } = await chrome.storage.local.get({ editPause: DEFAULT_EDIT_PAUSE_MS });
		return typeof editPause === 'number' && Number.isFinite(editPause) && editPause >= 0 ? editPause : DEFAULT_EDIT_PAUSE_MS;
	} catch (e) {
		console.error("Draft§erve couldn't read the editing pause:", e);
		return DEFAULT_EDIT_PAUSE_MS;
	}
}

/**
 * @brief Saves the editing pause.
 * @param pause In ms; rounded down, and never below 0.
 */
export async function setEditPause(pause: number): Promise<void> {
	await chrome.storage.local.set({ editPause: Number.isFinite(pause) ? Math.max(0, Math.trunc(pause)) : DEFAULT_EDIT_PAUSE_MS });
}

/** @brief Whether Draft§erve is on for sites without their own setting (off unless turned on;
 * markdown/archive/71-packed-installs-and-default-off-plan.md, step 1). A saved value stays. */
export async function onByDefault(): Promise<boolean> {
	const { defaultEnable } = await chrome.storage.local.get({ defaultEnable: false });
	return defaultEnable === true;
}

/** @brief Saves whether Draft§erve is on for sites without their own setting. */
export async function setOnByDefault(on: boolean): Promise<void> {
	await chrome.storage.local.set({ defaultEnable: on });
}

/**
 * @brief A site's own setting.
 * @param site The site's host name.
 * @return True or false, or undefined when it has none.
 */
export async function savedSiteSetting(site: string): Promise<boolean | undefined> {
	const names = namesOf(site);
	const stored = await chrome.storage.local.get(names.map(siteKey));
	for (const name of names) {
		const value = stored[siteKey(name)];
		if (typeof value === 'boolean') return value;
	}
	return undefined;
}

/**
 * @brief Whether Draft§erve is on for a site: its own setting, else the default.
 * @param site The site's host name.
 */
export async function isOnForSite(site: string): Promise<boolean> {
	return (await savedSiteSetting(site)) ?? (await onByDefault());
}

/**
 * @brief Turns Draft§erve on or off for a site.
 * @param site The site's host name.
 * @param on On or off.
 * @param replace False: only when the site has no setting yet.
 */
export async function setSite(site: string, on: boolean, replace = true): Promise<void> {
	if (!replace && (await savedSiteSetting(site)) !== undefined) return;
	await chrome.storage.local.set({ [siteKey(site)]: on });
}

/** @brief The sites turned on by their own setting, in alphabetical order. */
export async function sitesTurnedOn(): Promise<string[]> {
	const all: Record<string, unknown> = await chrome.storage.local.get(null);
	const prefix = siteKey('');
	return Object.entries(all)
		.filter(([k, v]) => k.startsWith(prefix) && v === true)
		.map(([k]) => k.slice(prefix.length))
		.sort((a, b) => a.localeCompare(b));
}

/** @brief The personal dictionary (empty when none is saved; older versions saved null). */
export async function getDictionary(): Promise<string[]> {
	const { userDictionary } = await chrome.storage.local.get({ userDictionary: [] });
	return Array.isArray(userDictionary) ? userDictionary : [];
}

/**
 * @brief Saves the personal dictionary, each word once.
 * @param words The words.
 * @return The words saved.
 */
export async function saveDictionary(words: string[]): Promise<string[]> {
	const unique = [...new Set(words)];
	await chrome.storage.local.set({ userDictionary: unique });
	return unique;
}
