/**
 * Draft§erve for Windows: the optional desktop version, offered by the browser extension
 * (markdown/archive/04-windows_plan.md).
 *
 * The offer appears only on Windows, and only once the proxy has the desktop download, so
 * builds made before the desktop version exists behave as before. The desktop version is
 * reached through native messaging, a permission asked for only when the user accepts the offer.
 */

import type { AiSettings } from './ai/aiStage';
import ToBackground from './toBackground';

/** The name the desktop version registers with Firefox and Chrome for native messaging. */
export const DESKTOP_HOST = 'com.atomiq.draftserve';

/** 'declined' once the user says "No thanks" (Settings → Desktop still offers it). */
export const DESKTOP_OFFER_KEY = 'desktopOffer';

/** Shown in Settings and the toolbar panel when the connection to Draft§erve Desktop stopped trying
 * (hub state 'paused'; markdown/archive/71-packed-installs-and-default-off-plan.md, step 3). */
export const DESKTOP_PAUSED_TEXT = 'Draft§erve Desktop is not answering. Checks that need it are paused.';
/** Tests only: show the offer on any system, without checking the download. */
export const DESKTOP_TESTING_KEY = 'desktopTesting';

export type DesktopState =
	| { kind: 'unavailable' } // not Windows, or the proxy has no desktop download
	| { kind: 'offer' } // can be installed
	| { kind: 'waiting' } // permission given, but the desktop version doesn't answer yet
	| { kind: 'installed'; version: string };

async function testing(): Promise<boolean> {
	return (await chrome.storage.local.get({ [DESKTOP_TESTING_KEY]: false }))[DESKTOP_TESTING_KEY] === true;
}

async function isWindows(): Promise<boolean> {
	return (await chrome.runtime.getPlatformInfo()).os === 'win';
}

function downloadUrl(ai: AiSettings): string {
	return `${ai.proxyUrl.replace(/\/+$/, '')}/download/windows`;
}

async function hasPermission(): Promise<boolean> {
	return chrome.permissions.contains({ permissions: ['nativeMessaging'] });
}

/** Ask the desktop version for its version; null when it isn't installed or doesn't answer. */
async function desktopVersion(): Promise<string | null> {
	try {
		const reply = await chrome.runtime.sendNativeMessage(DESKTOP_HOST, {
			kind: 'hello',
			version: chrome.runtime.getManifest().version,
		});
		return typeof reply?.version === 'string' ? reply.version : null;
	} catch {
		return null;
	}
}

/** Whether the proxy offers the desktop download (a HEAD request, with the AI token). */
async function downloadExists(ai: AiSettings): Promise<boolean> {
	try {
		const r = await fetch(downloadUrl(ai), {
			method: 'HEAD',
			headers: { Authorization: `Bearer ${ai.token}` },
		});
		return r.ok;
	} catch {
		return false;
	}
}

/** Whether Settings shows the Connect button: on Windows (or in tests), whether or not the
 * download is offered, since the desktop version can be installed from a plain download. */
export async function canConnect(): Promise<boolean> {
	return (await testing()) || (await isWindows());
}

export async function desktopState(): Promise<DesktopState> {
	if (await hasPermission()) {
		const version = await desktopVersion();
		if (version) return { kind: 'installed', version };
	}
	if (!(await testing())) {
		if (!(await isWindows())) return { kind: 'unavailable' };
		if (!(await downloadExists(await ToBackground.getAiSettings()))) return { kind: 'unavailable' };
	}
	return (await hasPermission()) ? { kind: 'waiting' } : { kind: 'offer' };
}

/**
 * Accept the offer: ask for the native-messaging permission, then download the installer.
 * Must run from a click on an extension page (browsers ask for permissions only then).
 * Returns false if the user refused the permission.
 */
export async function installDesktop(): Promise<boolean> {
	if (!(await chrome.permissions.request({ permissions: ['nativeMessaging'] }))) return false;
	await downloadDesktop();
	return true;
}

/** Download the installer through the proxy, sending the AI token as every proxy request does. */
export async function downloadDesktop(): Promise<void> {
	const ai = await ToBackground.getAiSettings();
	const r = await fetch(downloadUrl(ai), { headers: { Authorization: `Bearer ${ai.token}` } });
	if (!r.ok) throw new Error(`The download failed (HTTP ${r.status}).`);
	const name =
		/filename="?([^";]+)"?/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ??
		`Draftserve-${chrome.runtime.getManifest().version}.exe`;
	const a = document.createElement('a');
	a.href = URL.createObjectURL(await r.blob());
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
