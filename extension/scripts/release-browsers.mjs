#!/usr/bin/env node
/**
 * @file release-browsers.mjs
 * @brief Makes the packed, signed browser builds and publishes them with their update files
 * (markdown/archive/71-packed-installs-and-default-off-plan.md, step 4).
 *
 * 1. Builds Firefox (packages/plugin/build) and Chrome (packages/plugin/build-chrome).
 * 2. Firefox: Mozilla signs the build as a private ("unlisted") add-on (web-ext sign). The API key and
 *    secret come from ~/.config/draftserve/amo.env (see sign-firefox.sh), outside the project.
 * 3. Chrome: zips the build (the system zip program) and writes chrome/latest.json with the version,
 *    the zip's name and its SHA-256. Chrome on Windows refuses a .crx from a private server on a
 *    computer that is not managed, so the copy is loaded unpacked and updated from the zip (plan 71,
 *    step 4a). The fixed extension ID comes from the public key in the release settings.
 * 4. Copies the .xpi and the zip to the served folder, then writes updates.json and latest.json.
 *    The update files come last, so nothing reads an update whose file is missing.
 *
 * The Firefox update URL is read from the built manifest. The update address, the Chrome key, the served
 * folder and the Chrome update hint come from the builder's release settings, ~/.config/draftserve/release.json
 * (packages/plugin/localConfig.ts), outside the project.
 * Signed copies are also kept in draftserve/signed/<version>/ (in .gitignore).
 * Nothing is published if any step fails. Mozilla signs each version only once, so raise the version
 * before a new release.
 *
 * Usage (from draftserve/extension): node scripts/release-browsers.mjs
 * Environment:
 *   DRAFTSERVE_UPDATES_DIR  the served folder (default: "updatesDir" in the release settings)
 *   DRAFTSERVE_AMO_KEYS     the AMO key file (default ~/.config/draftserve/amo.env)
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** @brief draftserve/extension. */
const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
/** @brief The plugin package, which has web-ext as a dev dependency. */
const PLUGIN_DIR = path.join(EXTENSION_DIR, 'packages/plugin');
const FIREFOX_BUILD = path.join(PLUGIN_DIR, 'build');
const CHROME_BUILD = path.join(PLUGIN_DIR, 'build-chrome');
const CONFIG_DIR = path.join(homedir(), '.config/draftserve');
const AMO_KEYS = process.env.DRAFTSERVE_AMO_KEYS || path.join(CONFIG_DIR, 'amo.env');
const RELEASE_CONFIG = process.env.DRAFTSERVE_RELEASE_CONFIG || path.join(CONFIG_DIR, 'release.json');
/** @brief The builder's release settings (see packages/plugin/localConfig.ts for the fields). */
const SETTINGS = readSettings();
const UPDATES_DIR = process.env.DRAFTSERVE_UPDATES_DIR || SETTINGS.updatesDir;
/** @brief The served Chrome folder, at <updateBase>/chrome/ (plan 71, step 4a). */
const CHROME_SERVED = UPDATES_DIR ? path.join(UPDATES_DIR, 'chrome') : '';
/** @brief Firefox's add-on ID (src/manifest.ts, browser_specific_settings.gecko.id). */
const FIREFOX_ID = 'draftserve@atomiq';

/**
 * @brief Reads the builder's release settings. A missing file gives no settings (main() then names what is
 * missing). A file that can't be read or isn't a JSON object stops the release with a message.
 * @return The settings.
 */
function readSettings() {
	if (!existsSync(RELEASE_CONFIG)) return {};
	let data;
	try {
		data = JSON.parse(readFileSync(RELEASE_CONFIG, 'utf8'));
	} catch (e) {
		throw new Error(`Couldn't read the release settings in ${RELEASE_CONFIG}: ${e instanceof Error ? e.message : String(e)}`);
	}
	if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error(`The release settings in ${RELEASE_CONFIG} must be a JSON object.`);
	return data;
}

/**
 * @brief Runs a program and stops the release if it fails.
 * @param file The program.
 * @param args Its arguments.
 * @param options Extra options for execFileSync (cwd, env).
 */
function run(file, args, options = {}) {
	try {
		execFileSync(file, args, { stdio: 'inherit', ...options });
	} catch (e) {
		throw new Error(`${path.basename(file)} ${args.join(' ')} failed: ${e instanceof Error ? e.message : String(e)}`);
	}
}

/**
 * @brief Reads a built manifest.json.
 * @param dir The build folder.
 * @return The manifest.
 */
function readManifest(dir) {
	try {
		return JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
	} catch (e) {
		throw new Error(`Couldn't read ${dir}/manifest.json: ${e instanceof Error ? e.message : String(e)}`);
	}
}

/**
 * @brief Reads KEY=VALUE lines (the AMO key file). Blank lines and lines starting with # are skipped.
 * @param file The file.
 * @return The values by name.
 */
function readEnvFile(file) {
	if (!existsSync(file)) throw new Error(`Missing ${file} (your Mozilla API key and secret). See sign-firefox.sh for the file format.`);
	const values = {};
	for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
		const found = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
		if (found && !line.trim().startsWith('#')) values[found[1]] = found[2].replace(/^(['"])(.*)\1$/, '$2');
	}
	if (!values.WEB_EXT_API_KEY || !values.WEB_EXT_API_SECRET) throw new Error(`${file} must have WEB_EXT_API_KEY and WEB_EXT_API_SECRET.`);
	return values;
}

/**
 * @brief The folder of an update URL, as a URL with no trailing slash.
 * @param url The update file's URL.
 * @return The folder's URL.
 */
function folderOf(url) {
	return url.replace(/\/[^/]*$/, '');
}

/**
 * @brief The served subfolder for a URL: the path after the first "/draftserve/" part, under UPDATES_DIR.
 * The web server serves UPDATES_DIR at the settings' updateBase (plan 71, step 5).
 * @param url The update file's URL.
 * @return The local folder.
 */
function servedFolder(url) {
	const sub = new URL(folderOf(url)).pathname.replace(/^\/draftserve\/?/, '');
	return path.join(UPDATES_DIR, sub);
}

/**
 * @brief Builds both browsers, as the build:firefox and build:chrome scripts do. It runs vite directly,
 * because those scripts call a bare `pnpm`, which isn't on PATH on every machine.
 */
function build() {
	const vite = path.join(PLUGIN_DIR, 'node_modules/.bin/vite');
	for (const browser of ['firefox', 'chrome']) {
		run(vite, ['build', '-l', 'warn'], { cwd: PLUGIN_DIR, env: { ...process.env, TARGET_BROWSER: browser } });
	}
}

/**
 * @brief Has Mozilla sign the Firefox build as unlisted.
 * @param version The version being released.
 * @param staging The folder for the signed file.
 * @return The signed .xpi's path.
 */
function signFirefox(version, staging) {
	const keys = readEnvFile(AMO_KEYS);
	const out = path.join(staging, 'firefox-sign');
	mkdirSync(out, { recursive: true });
	run(path.join(PLUGIN_DIR, 'node_modules/.bin/web-ext'), ['sign', '--channel', 'unlisted', '--source-dir', FIREFOX_BUILD, '--artifacts-dir', out], {
		cwd: PLUGIN_DIR,
		env: { ...process.env, ...keys },
	});
	const signed = readdirSync(out)
		.filter((f) => f.endsWith('.xpi'))
		.map((f) => path.join(out, f))
		.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
	if (!signed) throw new Error(`web-ext sign made no .xpi in ${out}.`);
	const xpi = path.join(staging, `draftserve-${version}.xpi`);
	renameSync(signed, xpi);
	return xpi;
}

/**
 * @brief Zips the Chrome build and writes its latest.json (plan 71, step 4a).
 * @param version The version being released.
 * @param staging The folder for the files.
 * @return The zip and latest.json paths.
 */
function zipChrome(version, staging) {
	const zip = path.join(staging, `draftserve-chrome-${version}.zip`);
	try {
		// zip adds to an existing file, so start from none.
		rmSync(zip, { force: true });
	} catch (e) {
		throw new Error(`Couldn't remove the old ${zip}: ${e instanceof Error ? e.message : String(e)}`);
	}
	run('zip', ['-r', '-X', '-q', zip, '.'], { cwd: CHROME_BUILD });
	let sha256;
	try {
		sha256 = createHash('sha256').update(readFileSync(zip)).digest('hex');
	} catch (e) {
		throw new Error(`Couldn't read ${zip}: ${e instanceof Error ? e.message : String(e)}`);
	}
	const latest = path.join(staging, 'latest.json');
	writeFileSync(latest, `${JSON.stringify({ version, zip: path.basename(zip), sha256 }, null, '\t')}\n`);
	return { zip, latest };
}

/**
 * @brief Writes Firefox's updates.json for one version.
 * @param file The path to write.
 * @param version The version.
 * @param xpiUrl The signed .xpi's URL.
 */
function writeFirefoxUpdates(file, version, xpiUrl) {
	const updates = { addons: { [FIREFOX_ID]: { updates: [{ version, update_link: xpiUrl }] } } };
	writeFileSync(file, `${JSON.stringify(updates, null, '\t')}\n`);
}

/**
 * @brief Checks that a folder exists and can be written, before anything is signed.
 * @param dir The folder.
 */
function checkWritable(dir) {
	try {
		accessSync(dir, constants.W_OK);
	} catch {
		throw new Error(`Can't write to ${dir}. Make it once with sudo and give it to your user (the install steps).`);
	}
}

/**
 * @brief The release: build, sign, zip, then publish.
 */
async function main() {
	if (!UPDATES_DIR) throw new Error(`No served folder: set "updatesDir" in ${RELEASE_CONFIG} or DRAFTSERVE_UPDATES_DIR.`);
	if (!SETTINGS.updateBase) throw new Error(`No update address: set "updateBase" in ${RELEASE_CONFIG}.`);
	checkWritable(UPDATES_DIR);
	build();

	const firefox = readManifest(FIREFOX_BUILD);
	const chrome = readManifest(CHROME_BUILD);
	const version = chrome.version;
	if (firefox.version !== version) throw new Error(`The builds differ: Firefox ${firefox.version}, Chrome ${version}.`);
	const firefoxUpdateUrl = firefox.browser_specific_settings?.gecko?.update_url;
	if (!firefoxUpdateUrl) throw new Error(`The Firefox manifest has no update URL ("updateBase" in ${RELEASE_CONFIG}).`);
	if (!chrome.key) throw new Error(`The Chrome manifest has no key, so its extension ID would change ("chromePublicKey" in ${RELEASE_CONFIG}).`);

	const staging = path.join(EXTENSION_DIR, '../signed', version);
	mkdirSync(staging, { recursive: true });
	const xpi = signFirefox(version, staging);
	const { zip, latest } = zipChrome(version, staging);
	const firefoxJson = path.join(staging, 'updates.json');
	writeFirefoxUpdates(firefoxJson, version, `${folderOf(firefoxUpdateUrl)}/${path.basename(xpi)}`);

	// Publish: the signed file and the zip first, the update files last.
	const firefoxDir = servedFolder(firefoxUpdateUrl);
	mkdirSync(firefoxDir, { recursive: true });
	mkdirSync(CHROME_SERVED, { recursive: true });
	copyFileSync(xpi, path.join(firefoxDir, path.basename(xpi)));
	copyFileSync(zip, path.join(CHROME_SERVED, path.basename(zip)));
	copyFileSync(firefoxJson, path.join(firefoxDir, path.basename(firefoxUpdateUrl)));
	copyFileSync(latest, path.join(CHROME_SERVED, path.basename(latest)));

	console.log(`Released ${version}.`);
	console.log(`  Firefox: ${firefoxUpdateUrl}`);
	console.log(`  Chrome:  ${SETTINGS.updateBase.replace(/\/+$/, '')}/chrome/latest.json`);
	if (SETTINGS.chromeUpdateHint) console.log(`           ${SETTINGS.chromeUpdateHint}`);
	console.log(`  Copies: ${staging}`);
}

main().catch((e) => {
	console.error(`Release stopped; nothing more was published. ${e instanceof Error ? e.message : String(e)}`);
	process.exit(1);
});
