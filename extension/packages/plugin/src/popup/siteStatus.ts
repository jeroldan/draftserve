/**
 * @file siteStatus.ts
 * @brief The toolbar panel's main part (markdown/archive/38-own-code-plan.md): whether Draft§erve is on for
 * the tab's site (the round button turns it on or off), why it can't run there when it can't, and
 * the AI's state.
 */
import { h, ICONS, type VNode } from 'draftserve-page';
import type { AiStatus } from '../ai/aiStage';
import { openSettingsAt } from '../settingsSection';
import ToBackground from '../toBackground';
import { blockedReason, browserSnapshot, pingTab } from './tabSnapshot';

/** @brief How many seconds the AI's status is asked again while the panel is open. */
const STATUS_TRIES = 60;

/** @brief The tab the panel was opened for. */
async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
	const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	return tab;
}

/** @brief Whether this is Firefox (its add-on pages can't be opened by an extension). */
function inFirefox(): boolean {
	try {
		return new URL(chrome.runtime.getURL('')).protocol === 'moz-extension:';
	} catch {
		return false;
	}
}

export class SiteStatus {
	private on = true;
	/** The tab's host name; '' until known. */
	private site = '';
	/** The site's setting is read only once the site is known, and only kept for that site. */
	private known = false;
	/** False on the browser's own pages, where no extension may run. */
	private checkable = true;
	/** Null until the tab answers (or doesn't); false: Draft§erve isn't in the page. */
	private running: boolean | null = null;
	/** What the "can't check" message names: the address's start ("about:") or the store's site. */
	private blocked = '';
	private ai: AiStatus | null = null;
	private readonly firefox = inFirefox();

	/** @param redraw Redraws the panel. */
	constructor(private readonly redraw: () => void) {
		void this.start();
	}

	/** @brief Reads the tab, its site's setting, whether Draft§erve runs there, and the AI. */
	private async start(): Promise<void> {
		try {
			const tab = await activeTab();
			const url = tab?.url ?? '';
			const reason = url ? blockedReason(url) : 'no-url';
			if (reason.endsWith(':') || reason.includes('.')) this.blocked = reason;
			this.checkable = url !== '' && reason === '';
			try {
				// The full host name, as the badge's power button saves it, so the two always agree.
				this.site = url ? new URL(url).hostname : '';
			} catch {
				this.site = '';
			}
			this.known = true;
			await this.readSetting();
			if (this.checkable && tab?.id != null) {
				this.running = await this.isRunning(tab);
				this.redraw();
			}
		} catch (e) {
			console.error("Draft§erve couldn't read the tab:", e);
		}
		// Stay in step if the badge's power button changes the setting while the panel is open.
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === 'local' && Object.keys(changes).some((k) => k.startsWith('domainStatus ') || k === 'defaultEnable')) {
				void this.readSetting();
			}
		});
		// The checker may still be starting, or a paused AI may come back: keep asking while the panel
		// is open. The first ask also checks at once whether a paused AI is back.
		void this.readAi(STATUS_TRIES, true);
	}

	/** @brief Reads whether Draft§erve is on for the site. */
	private async readSetting(): Promise<void> {
		if (!this.known) return;
		const asked = this.site;
		const on = await ToBackground.getDomainEnabled(asked);
		if (asked === this.site) {
			this.on = on;
			this.redraw();
		}
	}

	/**
	 * @brief Reads the AI's state, again each second.
	 * @param triesLeft How many more times.
	 * @param checkNow Ask whether a paused AI is back.
	 */
	private async readAi(triesLeft: number, checkNow = false): Promise<void> {
		try {
			this.ai = await ToBackground.getAiStatus(checkNow);
			this.redraw();
		} catch {
			// The background is still waking up; try again.
		}
		if (triesLeft > 0) setTimeout(() => void this.readAi(triesLeft - 1), 1000);
	}

	/**
	 * @brief Whether the page's content script answers. When it doesn't, the error log gets why, with
	 * what the other tabs looked like (the site only, never the full address or title: they can hold
	 * searches and mail). The background drops the entry when an ordinary cause explains it.
	 * @param tab The tab.
	 */
	private async isRunning(tab: chrome.tabs.Tab): Promise<boolean> {
		const problem = await pingTab(tab.id!);
		if (problem === '') return true;
		const snapshot = await browserSnapshot(tab.id!).catch((e) => ({ snapshotFailed: String(e?.message ?? e) }));
		let site = '';
		try {
			site = new URL(tab.url ?? '').host;
		} catch {
			// No readable address: the entry has no site.
		}
		await ToBackground.logError("Draft§erve isn't running on this page.", { problem, tabStatus: tab.status, ...snapshot }, site, true, tab.id).catch((e) =>
			console.info("Draft§erve couldn't log that it isn't running on this page:", e),
		);
		return false;
	}

	/** @brief The round button: turns Draft§erve on or off for the site. */
	private async toggle(): Promise<void> {
		if (!this.known || !this.checkable) return;
		this.on = !this.on;
		this.redraw();
		await ToBackground.setDomainEnabled(this.site, this.on);
	}

	/** @brief Opens Settings at a section and closes the panel. */
	private async openSettings(section: Parameters<typeof openSettingsAt>[0]): Promise<void> {
		await openSettingsAt(section);
		window.close();
	}

	/** @brief What's said under the title. */
	private explanation(): VNode[] {
		if (!this.checkable) {
			return [
				h('h1', {}, "Can't check this page"),
				h(
					'p',
					{ className: 'small' },
					this.blocked.endsWith(':')
						? 'Draft§erve is being blocked by the browser on this page.'
						: this.blocked
							? `${this.blocked} can't be checked. The browser doesn't allow extensions on its store.`
							: "The browser doesn't allow extensions on this page.",
				),
			];
		}
		if (this.running === false) {
			return [
				h('h1', {}, 'Not running here'),
				h('div', { className: 'links' }, [
					h(
						'button',
						{
							className: 'link',
							onclick: async () => {
								const tab = await activeTab();
								if (tab?.id != null) await chrome.tabs.reload(tab.id);
								window.close();
							},
						},
						'Reload page',
					),
					h('button', { className: 'link', onclick: () => void this.openSettings('errors') }, 'See why in the error log'),
					this.firefox
						? h('span', { className: 'muted' }, 'Still not? Add-ons → Draft§erve → Permissions')
						: h(
								'button',
								{
									className: 'link',
									onclick: async () => {
										await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
										window.close();
									},
								},
								'Still not? Check site access',
							),
				]),
			];
		}
		return [
			h('h1', { title: this.site }, `${this.on ? 'On' : 'Off'} for ${this.site || 'this site'}`),
			h('p', { className: 'small nowrap' }, `Click the button to turn it ${this.on ? 'off' : 'on'}.`),
		];
	}

	view(): VNode {
		const ai = this.ai;
		return h('section', { className: 'site' }, [
			h('button', {
				type: 'button',
				className: `power${this.on && this.checkable ? '' : ' off'}${this.checkable ? '' : ' blocked'}`,
				title: this.on ? 'Turn off for this site' : 'Turn on for this site',
				html: ICONS.power,
				onclick: () => void this.toggle(),
			}),
			h('div', { className: 'site-text' }, [
				...this.explanation(),
				ai?.checkerMessage ? h('p', { className: 'note' }, ai.checkerMessage) : null,
				ai && ai.contextChecker !== undefined
					? h(
							'p',
							{ className: 'note faint', id: 'context-checker' },
							ai.contextChecker === 'cloud' ? 'Grammar: the AI' : `Grammar: not checked${ai.grammarWhy ? `: ${ai.grammarWhy}` : ''}`,
						)
					: null,
				this.checkable && ai && ai.contextChecker === 'cloud' && ai.message
					? h('p', { className: 'note' }, [
							`${ai.message} `,
							h('button', { className: 'link', onclick: () => void this.openSettings('ai') }, 'Checking settings'),
						])
					: null,
			]),
		]);
	}
}
