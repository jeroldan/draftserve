/**
 * Draft§erve: findings the writer flagged as wrong ("Flag for review" on the card), with an
 * optional note saying why. They are kept only in this browser (chrome.storage.local) and are
 * never sent anywhere. Settings → Flagged findings lists them and downloads them as JSON, so
 * the rules and the AI prompts can be fixed.
 *
 * Used by the content script (to save) and the Options page (to list); no background involved.
 */

import type { FlagReport } from 'draftserve-page';

export const FLAGGED_KEY = 'flaggedFindings';
const MAX_FLAGS = 500;

export type FlaggedFinding = FlagReport & { time: string; host: string; version: string };

export async function getFlagged(): Promise<FlaggedFinding[]> {
	const r = await chrome.storage.local.get({ [FLAGGED_KEY]: [] });
	return Array.isArray(r[FLAGGED_KEY]) ? r[FLAGGED_KEY] : [];
}

export async function addFlagged(report: FlagReport, host: string): Promise<void> {
	const all = await getFlagged();
	all.push({
		time: new Date().toISOString(),
		host,
		version: chrome.runtime.getManifest().version,
		...report,
	});
	if (all.length > MAX_FLAGS) all.splice(0, all.length - MAX_FLAGS);
	await chrome.storage.local.set({ [FLAGGED_KEY]: all });
}

export async function setFlagged(all: FlaggedFinding[]): Promise<void> {
	await chrome.storage.local.set({ [FLAGGED_KEY]: all });
}
