/**
 * @file otherCheckers.ts
 * @brief Settings → Other checkers (conflicts.ts): the notice about the browser's own spellcheck,
 * the checkers being ignored, and the sites where Draft§erve paused itself because of another one.
 */
import { h, type VNode } from 'draftserve-page';
import { CONFLICT_IGNORED_KEY, checkerName, conflictPauseKey, SPELLCHECK_NOTICE_OFF_KEY } from '../../conflicts';
import ToBackground from '../../toBackground';
import { button, card, checkbox, count, onStorageChange, setting } from '../../ui/kit';
import type { Section } from './section';

const PAUSE_PREFIX = conflictPauseKey('');

export class OtherCheckers implements Section {
	private spellcheckNotice = true;
	private ignored: string[] = [];
	/** Sites where Draft§erve is paused because of another checker: [site, checker names]. */
	private paused: [string, string][] = [];
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.refresh();
		onStorageChange(() => void this.refresh());
	}

	/** @brief Reads the settings. */
	private async refresh(): Promise<void> {
		try {
			const all = await chrome.storage.local.get(null);
			this.spellcheckNotice = all[SPELLCHECK_NOTICE_OFF_KEY] !== true;
			this.ignored = (all[CONFLICT_IGNORED_KEY] as string[] | undefined) ?? [];
			this.paused = Object.entries(all)
				.filter(([k, v]) => k.startsWith(PAUSE_PREFIX) && typeof v === 'string')
				.map(([k, v]) => [k.slice(PAUSE_PREFIX.length), v as string]);
			this.redraw();
		} catch (e) {
			console.error("Draft§erve couldn't read the other checkers' settings:", e);
		}
	}

	/** @brief Draft§erve checks again on a site it paused itself on. */
	private async resume(site: string): Promise<void> {
		await chrome.storage.local.remove(conflictPauseKey(site));
		await ToBackground.setDomainEnabled(site, true);
	}

	view(): VNode {
		const line = (text: string, action: VNode) =>
			h('div', { className: 'row' }, [h('span', { style: { fontWeight: '600' } }, text), action]);
		return card('conflicts', 'Other checkers', [
			h(
				'p',
				{ className: 'muted' },
				'When another spelling or grammar checker extension is checking a page, Draft§erve says so on its badge and in its panel, and offers to pause itself there.',
			),
			setting(
				"Show the notice about the browser's own spellcheck",
				"The browser's spellcheck may underline words that Draft§erve underlines too. Turning it off is done in the browser's settings. Uncheck this to stop the notice.",
				checkbox(this.spellcheckNotice, (on) => void chrome.storage.local.set({ [SPELLCHECK_NOTICE_OFF_KEY]: !on })),
			),
			this.ignored.length === 0 && this.paused.length === 0
				? null
				: h('div', { className: 'notice warn', style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, [
						...this.ignored.map((id) =>
							line(
								`● Ignoring ${checkerName(id)}`,
								button('Unignore', () => void chrome.storage.local.set({ [CONFLICT_IGNORED_KEY]: this.ignored.filter((i) => i !== id) })),
							),
						),
						...this.paused.map(([site, names]) =>
							line(`● Paused on ${site} because of ${names}`, button('Resume', () => void this.resume(site))),
						),
					]),
		], { status: this.paused.length + this.ignored.length === 0 ? 'Nothing paused or ignored' : [this.paused.length ? `${count(this.paused.length, 'site', 'sites')} paused` : '', this.ignored.length ? `${count(this.ignored.length, 'checker', 'checkers')} ignored` : ''].filter(Boolean).join(' · ') });
	}
}
