/**
 * @file desktop.ts
 * @brief Settings → Desktop: syncing with Draft§erve Desktop (background/hub.ts), and installing the
 * desktop version (desktop.ts). Shown only where one of them applies.
 */
import { h, type VNode } from 'draftserve-page';
import type { HubStatus } from '../../background/hub';
import { canConnect, DESKTOP_OFFER_KEY, DESKTOP_PAUSED_TEXT, type DesktopState, desktopState, downloadDesktop, installDesktop } from '../../desktop';
import ToBackground from '../../toBackground';
import { button, card } from '../../ui/kit';
import type { Section } from './section';

/** @brief The hub's kinds, as the desktop app's grid names them. */
const KIND_NAMES: Record<string, string> = {
	dictionary: 'dictionary',
	ignored: 'ignored issues',
	flagged: 'flagged findings',
	rules: 'rules and dialect',
	ai: 'AI connection',
	sites: 'sites',
	checkers: 'other checkers',
};

/** @brief How often the connection is read again while the page is open, in ms (it changes on its own). */
const HUB_POLL_MS = 3000;

/** @brief The connection to Draft§erve Desktop in a few words, for the collapsed panel (user, 2026-11-09). */
const HUB_STATUS: Record<HubStatus['state'], string> = {
	'no-permission': 'Not connected',
	connecting: 'Connecting…',
	connected: 'Connected',
	'not-installed': 'Not installed',
	'not-running': 'Not running',
	paused: 'Not answering',
};

export class DesktopSection implements Section {
	private state: DesktopState = { kind: 'unavailable' };
	private connectable = false;
	private hub: HubStatus = { state: 'no-permission', kinds: [] };
	private error = '';
	private busy = false;
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.refresh();
		setInterval(() => {
			// A failed read keeps the last status shown; the next read tries again.
			ToBackground.getHubStatus().then(
				(s) => {
					this.hub = s;
					this.redraw();
				},
				() => undefined,
			);
		}, HUB_POLL_MS);
	}

	/** @brief Reads the install state, whether this browser can connect, and the connection. */
	private async refresh(): Promise<void> {
		try {
			[this.state, this.connectable, this.hub] = await Promise.all([desktopState(), canConnect(), ToBackground.getHubStatus()]);
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
		}
		this.redraw();
	}

	/**
	 * @brief Runs an install step, shows what went wrong, and reads the state again.
	 * @param action The step.
	 */
	private async run(action: () => Promise<unknown>): Promise<void> {
		this.busy = true;
		this.error = '';
		this.redraw();
		try {
			await action();
			await chrome.storage.local.remove(DESKTOP_OFFER_KEY);
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
		}
		this.busy = false;
		await this.refresh();
	}

	/**
	 * @brief Asks the browser's permission to talk to Draft§erve Desktop, then connects. Firefox
	 * allows the request only directly inside the click, so it comes before anything is awaited.
	 */
	private connect(): void {
		this.busy = true;
		this.error = '';
		chrome.permissions
			.request({ permissions: ['nativeMessaging'] })
			.then(async (granted) => {
				if (!granted) {
					this.error = "The browser didn't allow Draft§erve to talk to Draft§erve Desktop.";
					return;
				}
				this.hub = await ToBackground.connectHub();
			})
			.catch((e) => (this.error = e instanceof Error ? e.message : String(e)))
			.finally(() => {
				this.busy = false;
				this.redraw();
			});
		this.redraw();
	}

	/** @brief The Sync part. */
	private sync(): VNode {
		const hub = this.hub;
		const syncing = hub.kinds.map((k) => KIND_NAMES[k] ?? k).join(', ');
		let body: VNode[];
		if (hub.state === 'no-permission') {
			body = [
				h(
					'p',
					{ className: 'muted' },
					'Draft§erve Desktop keeps your dictionary and settings the same in every browser and in VS Code. Click Connect, then Allow when the browser asks.',
				),
				h('div', {}, button('Connect to Draft§erve Desktop', () => this.connect(), { main: true, disabled: this.busy })),
			];
		} else if (hub.state === 'connecting') {
			body = [h('p', { className: 'small' }, 'Connecting to Draft§erve Desktop…')];
		} else if (hub.state === 'connected') {
			body = [
				h('p', { className: 'small' }, 'Connected to Draft§erve Desktop ✓'),
				h('p', { className: 'muted' }, [
					syncing ? `Syncing: ${syncing}.` : 'Nothing syncs with this browser yet.',
					" Choose what syncs in the desktop app's Settings → Sync.",
				]),
			];
		} else if (hub.state === 'paused') {
			// No more tries until the user asks (markdown/archive/71-packed-installs-and-default-off-plan.md, step 3).
			body = [
				h('p', { className: 'small' }, DESKTOP_PAUSED_TEXT),
				h('div', {}, button('Check again', () => void this.run(async () => (this.hub = await ToBackground.connectHub())), { disabled: this.busy })),
			];
		} else {
			body = [
				h('p', { className: 'small' }, [
					hub.state === 'not-installed'
						? "This browser can't find Draft§erve Desktop. Install it, or start it once so it can register with this browser."
						: "Draft§erve Desktop isn't running.",
					" Draft§erve keeps working on its own, and syncs when it's back.",
				]),
				h('div', {}, button('Try again', () => void this.run(async () => (this.hub = await ToBackground.connectHub())), { disabled: this.busy })),
			];
		}
		return h('div', { className: 'setting-text', style: { gap: '8px' } }, [h('h3', {}, 'Sync with Draft§erve Desktop'), ...body]);
	}

	/** @brief The install part. */
	private install(): VNode | null {
		const s = this.state;
		if (s.kind === 'installed') {
			return h('div', { className: 'setting-text' }, [
				h('p', { className: 'small' }, `Desktop version installed ✓ (version ${s.version})`),
				h(
					'p',
					{ className: 'muted' },
					`Select text in any Windows program, then press ${this.hub.shortcut ?? 'the shortcut set in Draft§erve Desktop → Settings → Writing'}, or right-click it and choose Draft§erve Tools → Check Spelling & Grammar. It uses the AI settings and personal dictionary from here.`,
				),
			]);
		}
		if (s.kind === 'unavailable') return null;
		return h('div', { className: 'setting-text', style: { gap: '12px' } }, [
			h('div', { className: 'setting-text' }, [
				h('h3', {}, 'Also check text in other Windows programs'),
				h(
					'p',
					{ className: 'muted' },
					'Select text anywhere, press Ctrl+Alt+D, then Q (or right-click it and choose Draft§erve Tools → Check Spelling & Grammar), and Draft§erve checks it. You can change the shortcut in the desktop version. It uses the AI settings and personal dictionary from here, and works while Draft§erve is installed in a browser on this PC.',
				),
			]),
			...(s.kind === 'waiting'
				? [
						h(
							'div',
							{ className: 'notice warn' },
							'Run the downloaded Draftserve file to finish. Windows may say "Windows protected your PC": click More info, then Run anyway.',
						),
						h('div', { className: 'buttons' }, [
							button('Check again', () => void this.run(async () => undefined), { disabled: this.busy }),
							button('Download again', () => void this.run(downloadDesktop), { disabled: this.busy }),
						]),
					]
				: [h('div', {}, button('Install desktop version', () => void this.run(installDesktop), { main: true, disabled: this.busy }))]),
		]);
	}

	view(): VNode | null {
		if (this.state.kind === 'unavailable' && !this.connectable) return null;
		return card('desktop', 'Desktop', [
			this.connectable ? this.sync() : null,
			this.install(),
			this.error ? h('p', { className: 'error-text' }, this.error) : null,
		], { status: HUB_STATUS[this.hub.state] ?? '' });
	}
}
