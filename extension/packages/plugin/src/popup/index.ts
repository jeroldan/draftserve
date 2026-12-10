/**
 * @file popup/index.ts
 * @brief The toolbar panel (markdown/archive/38-own-code-plan.md): Draft§erve's name and version, then the
 * strips that need the writer (check log on, Draft§erve Desktop not answering, the page's warnings,
 * the desktop offer), then the first-run steps or the site's on/off switch, and a link to Settings.
 */
import '../ui/pages.css';
import { h, mount, type Notice, type VNode } from 'draftserve-page';
import logo from '/icons/draftserve-icon.svg';
import { DESKTOP_OFFER_KEY, DESKTOP_PAUSED_TEXT, desktopState } from '../desktop';
import { openSettingsAt, type SettingsSection } from '../settingsSection';
import ToBackground from '../toBackground';
import { SiteStatus } from './siteStatus';
import { welcome } from './welcome';

/** @brief Which part the panel shows: the first-run steps, or the site's switch. */
type Page = 'onboarding' | 'main';

/** @brief A back arrow, for leaving the first-run steps. */
const BACK_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8H3M7 4L3 8l4 4"/></svg>';

let page: Page = 'main';
let logging = false;
let notices: Notice[] = [];
let desktopOffer = false;
/** True when the connection to Draft§erve Desktop stopped trying (plan 71, step 3). */
let desktopPaused = false;
/** True while "Check again" waits for its answer. */
let checkingAgain = false;
const version = `v${chrome.runtime.getManifest().version}`;

/** @brief The id of the tab the panel was opened for. */
async function activeTabId(): Promise<number | undefined> {
	const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	return tab?.id;
}

/** @brief Reads the page's warnings and reminders (another checker is on it), as the panel on the page shows them. */
async function readNotices(): Promise<void> {
	const id = await activeTabId();
	if (id == null) return;
	try {
		const r = await chrome.tabs.sendMessage(id, { kind: 'draftserveNotices' }, { frameId: 0 });
		notices = r?.notices ?? [];
	} catch {
		notices = [];
	}
	redraw();
}

/** @brief Runs a notice's button in the page; the page reloads its list once the setting is saved. */
async function runNotice(noticeId: string, buttonId: string): Promise<void> {
	const id = await activeTabId();
	if (id == null) return;
	await chrome.tabs.sendMessage(id, { kind: 'draftserveRunNotice', noticeId, buttonId }, { frameId: 0 });
	setTimeout(() => void readNotices(), 400);
}

/** @brief Opens Settings, at a section when given, and closes the panel. */
function openSettings(section?: SettingsSection): void {
	openSettingsAt(section)
		.then(() => window.close())
		.catch((e) => console.error("Draft§erve couldn't open Settings:", e));
}

/** @brief Shows a part of the panel and remembers it. */
function show(next: Page): void {
	page = next;
	void chrome.storage.local.set({ popupState: { page } });
	redraw();
}

/**
 * @brief "Check again": asks the background to connect to Draft§erve Desktop now
 * (markdown/archive/71-packed-installs-and-default-off-plan.md, step 3). A failure is logged and shown in the console.
 */
async function checkAgain(): Promise<void> {
	checkingAgain = true;
	redraw();
	try {
		desktopPaused = (await ToBackground.connectHub()).state === 'paused';
	} catch (e) {
		console.error("Draft§erve couldn't connect to Draft§erve Desktop again:", e);
		ToBackground.logError("Draft§erve couldn't connect to Draft§erve Desktop again (toolbar panel).", { error: String(e) }).catch(
			(err: unknown) => console.error("Draft§erve couldn't log the error:", err),
		);
	}
	checkingAgain = false;
	redraw();
}

/** @brief The strips that need the writer's attention. */
function strips(): VNode[] {
	const out: VNode[] = [];
	if (logging) {
		out.push(
			h('button', { className: 'strip warn', onclick: () => openSettings('check-log') }, [
				'● Check log is ON: checked sentences are saved in this browser. ',
				h('span', { style: { textDecoration: 'underline' } }, 'Turn it off in Settings'),
			]),
		);
	}
	if (desktopPaused) {
		out.push(
			h('div', { className: 'strip warn', id: 'desktop-paused' }, [
				h('span', { className: 'grow' }, `● ${DESKTOP_PAUSED_TEXT}`),
				h('button', { className: 'strong', disabled: checkingAgain, onclick: () => void checkAgain() }, 'Check again'),
			]),
		);
	}
	for (const n of notices) {
		out.push(
			h('div', { className: `strip warn${n.buttonsBelow ? ' stacked' : ''}` }, [
				h('span', { className: 'grow' }, `● ${n.text}`),
				...n.buttons.map((b) => h('button', { onclick: () => void runNotice(n.id, b.id) }, b.label)),
			]),
		);
	}
	if (desktopOffer) {
		out.push(
			h('div', { className: 'strip info', id: 'desktop-offer' }, [
				h('span', { className: 'grow' }, 'Also check text in other Windows programs?'),
				h('button', { className: 'strong', onclick: () => openSettings('desktop') }, 'Set up'),
				h(
					'button',
					{
						onclick: async () => {
							desktopOffer = false;
							redraw();
							await chrome.storage.local.set({ [DESKTOP_OFFER_KEY]: 'declined' });
						},
					},
					'No thanks',
				),
			]),
		);
	}
	return out;
}

let redraw: () => void = () => undefined;
const site = new SiteStatus(() => redraw());

redraw = mount(document.getElementById('app')!, () =>
	h('div', { className: 'panel' }, [
		h('header', { className: 'panel-head' }, [
			h('div', { className: 'panel-name' }, [
				h('img', { src: logo, alt: 'Draft§erve logo' }),
				h('b', {}, 'Draft§erve'),
				// The box's name, so it can be referred to (markdown/archive/15-cloud-and-retest-plan.md).
				h('span', { className: 'muted' }, '· Toolbar panel'),
			]),
			page !== 'main'
				? h('button', { type: 'button', className: 'btn', title: 'Back', html: BACK_ICON, onclick: () => show('main') })
				: h('span', { className: 'version' }, version),
		]),
		...strips(),
		page === 'onboarding' ? welcome(() => show('main')) : site.view(),
		h('footer', { className: 'panel-foot' }, h('button', { className: 'link', onclick: () => openSettings() }, 'Settings')),
	]),
);

/** @brief Reads what the panel shows; each part redraws when it arrives. */
async function load(): Promise<void> {
	try {
		const { popupState } = await chrome.storage.local.get({ popupState: { page: 'onboarding' } });
		page = popupState?.page === 'onboarding' ? 'onboarding' : 'main';
		redraw();
	} catch (e) {
		console.error("Draft§erve couldn't read the panel's state:", e);
	}
	ToBackground.getCheckLog()
		.then((log) => {
			logging = log.enabled;
			redraw();
		})
		.catch(() => undefined);
	void readNotices();
	ToBackground.getHubStatus()
		.then((s) => {
			desktopPaused = s.state === 'paused';
			redraw();
		})
		.catch((e) => console.error("Draft§erve couldn't read the Draft§erve Desktop connection:", e));
	// Offer the desktop version until it's installed or declined.
	try {
		const { [DESKTOP_OFFER_KEY]: offer } = await chrome.storage.local.get({ [DESKTOP_OFFER_KEY]: '' });
		if (offer !== 'declined') {
			const s = await desktopState();
			desktopOffer = s.kind === 'offer' || s.kind === 'waiting';
			redraw();
		}
	} catch (e) {
		console.error("Draft§erve couldn't read the desktop offer:", e);
	}
}
void load();
