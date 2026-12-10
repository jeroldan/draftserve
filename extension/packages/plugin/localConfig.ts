/**
 * @file localConfig.ts
 * @brief The builder's own release settings, read at build time from a file outside the project:
 * ~/.config/draftserve/release.json (or the path in DRAFTSERVE_RELEASE_CONFIG). They are the values that
 * belong to one person's own copies, not to the code: where their Firefox copy looks for updates, and the
 * public key that gives their Chrome copy a fixed extension ID.
 *
 * The file is optional. Without it, the build has no update address and no key: Firefox then gets no
 * updates from a server, and Chrome gives the unpacked copy an ID from its folder.
 *
 * Example file:
 *   {
 *     "updateBase": "https://updates.example.lan/draftserve",
 *     "chromePublicKey": "MIIBIjANBgkq...",
 *     "updatesDir": "/srv/draftserve-updates",
 *     "chromeUpdateHint": "On Windows, run the copy script, then click Reload in chrome://extensions."
 *   }
 * Only the build reads `updateBase` and `chromePublicKey`; scripts/release-browsers.mjs also reads
 * `updatesDir` and `chromeUpdateHint`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** @brief The builder's release settings. Every field is optional. */
export interface LocalConfig {
	/** @brief The address under which firefox/updates.json and chrome/latest.json are served. */
	updateBase?: string;
	/** @brief Chrome's public key (base64), the public half of the builder's private key. */
	chromePublicKey?: string;
}

/** @brief The settings file's path. */
export const LOCAL_CONFIG_FILE =
	process.env.DRAFTSERVE_RELEASE_CONFIG || path.join(homedir(), '.config/draftserve/release.json');

/**
 * @brief Reads the builder's release settings. A missing file gives no settings. A file that can't be
 * read or isn't valid stops the build with a message, so a broken file is never silently ignored.
 * @return The settings.
 */
export function readLocalConfig(): LocalConfig {
	if (!existsSync(LOCAL_CONFIG_FILE)) return {};
	let data: unknown;
	try {
		data = JSON.parse(readFileSync(LOCAL_CONFIG_FILE, 'utf8'));
	} catch (e) {
		throw new Error(`Couldn't read the release settings in ${LOCAL_CONFIG_FILE}: ${e instanceof Error ? e.message : String(e)}`);
	}
	if (typeof data !== 'object' || data === null || Array.isArray(data)) {
		throw new Error(`The release settings in ${LOCAL_CONFIG_FILE} must be a JSON object.`);
	}
	const { updateBase, chromePublicKey } = data as Record<string, unknown>;
	for (const [name, value] of Object.entries({ updateBase, chromePublicKey })) {
		if (value !== undefined && (typeof value !== 'string' || value === '')) {
			throw new Error(`"${name}" in ${LOCAL_CONFIG_FILE} must be a text value.`);
		}
	}
	return {
		updateBase: (updateBase as string | undefined)?.replace(/\/+$/, ''),
		chromePublicKey: chromePublicKey as string | undefined,
	};
}
