/**
 * @file manifest.ts
 * @brief The extension's manifest (markdown/archive/38-own-code-plan.md), built by the extension build tool
 * for Firefox and Chrome from package.json's name, description and version.
 */
import { defineManifest } from '@crxjs/vite-plugin';
import { readLocalConfig } from '../localConfig';
import packageData from '../package.json';

/** @brief A development build (the build tool's dev server). */
const isDev = process.env.NODE_ENV === 'development';

/** @brief The browser being built for (the build scripts set TARGET_BROWSER; vite.config.ts checks it). */
const isChrome = (process.env.TARGET_BROWSER ?? 'chrome') === 'chrome';

/** @brief The builder's own release settings (localConfig.ts): none when the settings file isn't there. */
const local = readLocalConfig();

/**
 * @brief Where Firefox looks for new versions, from the builder's settings (`updateBase`). scripts/release-browsers.mjs
 * reads it from the built manifest and puts the update file there. None without the settings.
 */
export const FIREFOX_UPDATE_URL = local.updateBase ? `${local.updateBase}/firefox/updates.json` : undefined;

/**
 * @brief Chrome's public key, from the builder's settings (`chromePublicKey`). With it, Chrome gives the unpacked
 * copy the same extension ID from any folder. A public key is not a secret; the private key stays with the builder.
 */
export const CHROME_PUBLIC_KEY = local.chromePublicKey;

/**
 * @brief The extension pages' content security policy: only the extension's own scripts, styles and
 * fonts. Pages may reach http and https addresses (an AI server on your own network); a development
 * build also reaches the build tool's dev server.
 * @param dev A development build.
 * @return The policy.
 */
export function pagePolicy(dev: boolean): string {
	const connect = ["'self'", 'http://*:*', 'https://*:*'];
	const style = ["'self'", "'unsafe-inline'"];
	if (dev) {
		connect.push('http://localhost:5173', 'ws://localhost:5173', 'http://127.0.0.1:*', 'ws://127.0.0.1:*');
		style.push('http://localhost:5173', 'http://127.0.0.1:*');
	}
	return [
		// 'wasm-unsafe-eval' lets the Grammar Checker's WebAssembly engine run (markdown/archive/51-rust-engine-plan.md, step 5).
		"script-src 'self' 'wasm-unsafe-eval'",
		"object-src 'self'",
		`connect-src ${connect.join(' ')}`,
		`style-src ${style.join(' ')}`,
		"font-src 'self' data:",
	].join('; ');
}

export default defineManifest({
	name: `Draft§erve${isDev ? ' (dev)' : ''}`,
	description: packageData.description,
	version: packageData.version,
	manifest_version: 3,
	action: {
		default_popup: 'popup.html',
		default_icon: { '16': 'icons/icon-16.png', '32': 'icons/icon-32.png' },
	},
	options_page: 'options.html',
	browser_specific_settings: {
		gecko: {
			id: 'draftserve@atomiq',
			strict_min_version: '146.0',
			// Firefox requires this: the sentence being checked goes to Draft§erve Desktop's AI, so
			// Firefox tells the user at install time.
			data_collection_permissions: { required: ['websiteContent'] },
			// A signed unlisted add-on updates only from its own update file (plan 71, step 4).
			...(FIREFOX_UPDATE_URL ? { update_url: FIREFOX_UPDATE_URL } : {}),
		},
	},
	// Chrome: a fixed ID for a copy loaded unpacked (plan 71, step 4a). Chrome only; Firefox doesn't know this key.
	...(isChrome && CHROME_PUBLIC_KEY ? { key: CHROME_PUBLIC_KEY } : {}),
	background: {
		service_worker: 'src/background/index.ts',
		scripts: ['src/background/index.ts'],
		type: 'module',
	},
	content_scripts: [
		{
			matches: ['<all_urls>'],
			all_frames: true,
			match_about_blank: true,
			// Also frames whose address has no origin of its own (blob:, data:). The build tool's
			// manifest types don't list this key yet, so it's added past their check.
			...({ match_origin_as_fallback: true } as object),
			js: ['src/contentScript/index.ts'],
			run_at: 'document_idle',
		},
	],
	icons: {
		'16': 'icons/icon-16.png',
		'32': 'icons/icon-32.png',
		'48': 'icons/icon-48.png',
		'96': 'icons/icon-96.png',
		'128': 'icons/icon-128.png',
		'512': 'icons/icon-512.png',
	},
	// scripting: after an update, the new copy is put into open pages (markdown/archive/24-page-swap-retest-plan.md).
	// contextMenus: "Draft§erve Tools" for selected text (markdown/archive/45-text-selection-checker-fixes-plan.md);
	// Firefox accepts the same name as its "menus".
	permissions: ['storage', 'tabs', 'scripting', 'contextMenus'],
	// Draft§erve Desktop: asked for only when the user accepts the desktop offer (desktop.ts).
	optional_permissions: ['nativeMessaging'],
	content_security_policy: { extension_pages: pagePolicy(isDev) },
	// Every site: the new copy is put into open pages after an update (the content script already
	// runs on every site).
	host_permissions: ['http://*/*', 'https://*/*'],
});
