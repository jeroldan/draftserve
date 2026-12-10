/**
 * Draft§erve: this page's warnings and standing reminders (shown by the field badge and panel,
 * the toolbar popup, and the toolbar icon's blue "i").
 *
 * - Warning: another checker is working on this page. Answers: pause Draft§erve here, or ignore it.
 * - Reminders, kept until undone so they aren't forgotten: paused here because of a checker; a
 *   checker on this page is being ignored.
 * - Notice: the browser's own spellcheck may underline words too. Browsers don't let an extension
 *   read that setting, so it shows until the user chooses "Do not show this notice again".
 */

import type { PageChecker, Notice } from 'draftserve-page';
import {
	CONFLICT_IGNORED_KEY,
	conflictPauseKey,
	detectConflicts,
	joinNames,
	type KnownChecker,
	SPELLCHECK_NOTICE_OFF_KEY,
} from '../conflicts';
import ToBackground from '../toBackground';

const host = window.location.hostname;
const pauseKey = conflictPauseKey(host);

/**
 * @brief The browser spell-check notice, with the browser's name and where its setting is (the user,
 * 2026-12-09: Firefox showed "Chrome's spellcheck").
 * @return The notice text.
 */
function spellcheckNoticeText(): string {
	try {
		return /firefox/i.test(navigator.userAgent)
			? "Draft§erve can't tell if Firefox's spell-check is on. If it is, turn it off in Firefox's Settings → General → Language (Check your spelling as you type) to avoid double underlines."
			: "Draft§erve can't tell if Chrome's spell-check is on. If it is, turn it off in Chrome's Settings → Languages → Spell check to avoid double underlines.";
	} catch (e) {
		console.error('Draft§erve: could not read the browser name for the spell-check notice.', e);
		return "Draft§erve can't tell if the browser's spell-check is on. If it is, turn it off in the browser's settings to avoid double underlines.";
	}
}

/**
 * @brief What gave a checker away on this page, for the notice's Details (user's choice A, 2026-11-02:
 * shown in the notice, not logged; markdown/archive/35-notices-and-selection-window-plan.md).
 * @param k The checker found.
 * @return E.g. "Grammarly: 3 of its marks on this page (grammarly-extension)."
 */
function whatWasFound(k: KnownChecker): string {
	try {
		const count = document.querySelectorAll(k.selector).length;
		return `${k.name}: ${count} of its ${count === 1 ? 'mark' : 'marks'} on this page (${k.selector}).`;
	} catch (e) {
		return `${k.name}: its marks couldn't be counted (${String(e)}).`;
	}
}

export class PageNotices {
	private detected: KnownChecker[] = [];
	private ignored = new Set<string>();
	private spellcheckNoticeOff = false;
	/** The checker(s) Draft§erve was paused for on this site. */
	private pausedFor: string | null = null;
	private enabledHere = true;
	private notices: Notice[] = [];
	private reported = '';
	private detectTimer: number | null = null;
	/** Only the newest `load()` may apply what it read (an older one can finish last). */
	private loads = 0;
	/** Nothing is shown until the settings are read (an ignored checker would flash up first). */
	private loaded = false;
	/** The other-checker notice shows what was found (its Details button). */
	private showDetails = false;

	constructor(private fw: PageChecker) {}

	/** The storage keys whose change means `load()` again. */
	static affectedBy(key: string): boolean {
		return (
			key === CONFLICT_IGNORED_KEY ||
			key === SPELLCHECK_NOTICE_OFF_KEY ||
			key === pauseKey ||
			key.startsWith('domainStatus ') ||
			key === 'defaultEnable'
		);
	}

	async load(): Promise<void> {
		const mine = ++this.loads;
		let s: Record<string, unknown>;
		let enabledHere: boolean;
		try {
			s = await chrome.storage.local.get({
				[CONFLICT_IGNORED_KEY]: [],
				[SPELLCHECK_NOTICE_OFF_KEY]: false,
				[pauseKey]: null,
			});
			enabledHere = await ToBackground.getDomainEnabled(host);
		} catch {
			// The extension's background may still be starting; try again.
			if (mine === this.loads && chrome.runtime?.id) setTimeout(() => void this.load(), 1000);
			return;
		}
		if (mine !== this.loads) return;
		this.loaded = true;
		this.ignored = new Set(s[CONFLICT_IGNORED_KEY] as string[]);
		this.spellcheckNoticeOff = s[SPELLCHECK_NOTICE_OFF_KEY] === true;
		this.pausedFor = (s[pauseKey] as string | null) ?? null;
		this.enabledHere = enabledHere;
		// Turned back on some other way (the popup or Settings): the pause is over.
		if (this.enabledHere && this.pausedFor) {
			this.pausedFor = null;
			await chrome.storage.local.remove(pauseKey);
		}
		this.update();
	}

	/** Look for other checkers, at most once a second (the page calls this on every change). */
	detect(): void {
		if (this.detectTimer != null) return;
		this.detectTimer = window.setTimeout(() => {
			this.detectTimer = null;
			const found = detectConflicts(document, undefined, location.hostname);
			if (found.map((k) => k.id).join() === this.detected.map((k) => k.id).join()) return;
			this.detected = found;
			this.update();
		}, 1000);
	}

	list(): Notice[] {
		return this.notices;
	}

	private fresh(): KnownChecker[] {
		return this.detected.filter((k) => !this.ignored.has(k.id));
	}

	private update(): void {
		if (!this.loaded) return;
		const notices: Notice[] = [];
		if (this.pausedFor && !this.enabledHere) {
			notices.push({
				id: 'paused',
				text: `Paused here because of ${this.pausedFor}`,
				buttons: [{ id: 'resume', label: 'Resume' }],
			});
		}
		const fresh = this.fresh();
		if (fresh.length > 0 && this.enabledHere) {
			notices.push({
				id: 'conflict',
				text: `${joinNames(fresh.map((k) => k.name))} ${fresh.length === 1 ? 'is' : 'are'} also checking this page.`,
				buttons: [
					{ id: 'pause', label: 'Pause Draft§erve here', turnsOff: true },
					{ id: 'ignore', label: 'Ignore' },
					{ id: 'details', label: this.showDetails ? 'Hide details' : 'Details' },
				],
			});
		}
		for (const k of this.detected) {
			if (this.ignored.has(k.id)) {
				notices.push({ id: `ignored:${k.id}`, text: `Ignoring ${k.name}`, buttons: [{ id: 'unignore', label: 'Unignore' }] });
			}
		}
		if (!this.spellcheckNoticeOff && this.enabledHere) {
			notices.push({
				id: 'browser-spellcheck',
				text: spellcheckNoticeText(),
				buttons: [{ id: 'spellcheck-notice-off', label: 'Do not show this notice again.' }],
				buttonsBelow: true,
			});
		}
		// The toolbar icon shows the top page's list (one answer per tab), without the details.
		const texts = JSON.stringify(notices.map((n) => n.text));
		if (window === window.top && texts !== this.reported) {
			this.reported = texts;
			ToBackground.setPageNotices(notices.map((n) => n.text));
		}

		const conflict = notices.find((n) => n.id === 'conflict');
		if (conflict && this.showDetails) {
			conflict.text = [conflict.text, ...fresh.map(whatWasFound)].join(' ');
			conflict.buttonsBelow = true;
		}
		this.notices = notices;
		this.fw.noticesChanged();
	}

	/** A button on a notice was clicked (here or in the popup). Storage changes reload the list. */
	async run(noticeId: string, buttonId: string): Promise<void> {
		switch (buttonId) {
			case 'pause': {
				const names = joinNames(this.fresh().map((k) => k.name));
				// Off first, then the reason: `load()` drops a reason it finds while still on.
				await ToBackground.setDomainEnabled(host, false);
				await chrome.storage.local.set({ [pauseKey]: names });
				break;
			}
			case 'resume':
				await chrome.storage.local.remove(pauseKey);
				await ToBackground.setDomainEnabled(host, true);
				break;
			case 'ignore':
				for (const k of this.fresh()) this.ignored.add(k.id);
				await chrome.storage.local.set({ [CONFLICT_IGNORED_KEY]: [...this.ignored] });
				break;
			case 'unignore':
				this.ignored.delete(noticeId.replace(/^ignored:/, ''));
				await chrome.storage.local.set({ [CONFLICT_IGNORED_KEY]: [...this.ignored] });
				break;
			case 'details':
				// Shown in the notice; nothing is saved, so the popup's next read shows it too.
				this.showDetails = !this.showDetails;
				this.update();
				break;
			case 'spellcheck-notice-off':
				await chrome.storage.local.set({ [SPELLCHECK_NOTICE_OFF_KEY]: true });
				break;
		}
	}
}
