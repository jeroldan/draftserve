/**
 * @file checkLog.ts
 * @brief Settings → Check log (ai/checkLog.ts): record what's sent to the AI and its answers, for
 * troubleshooting; kept only in this browser.
 */
import { h, type VNode } from 'draftserve-page';
import ToBackground from '../../toBackground';
import { button, card, checkbox, count, download, fileStamp, onStorageChange, setting } from '../../ui/kit';
import type { Section } from './section';

export class CheckLogSection implements Section {
	private enabled = false;
	private entries = 0;
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.refresh();
		// Stay current if the log is switched or grows while this page is open.
		onStorageChange((keys) => {
			if (keys.includes('checkLogEnabled') || keys.includes('checkLog')) void this.refresh();
		});
	}

	/** @brief Reads whether the log is on and how many entries it has. */
	private async refresh(): Promise<void> {
		try {
			const log = await ToBackground.getCheckLog();
			this.enabled = log.enabled;
			this.entries = log.count;
			this.redraw();
		} catch (e) {
			console.error("Draft§erve couldn't read the check log:", e);
		}
	}

	/** @brief Saves the log as a JSON file (to share for troubleshooting). */
	private async download(): Promise<void> {
		const log = await ToBackground.getCheckLog(true);
		download(`draftserve-check-log-${fileStamp()}.json`, JSON.stringify(log.entries ?? [], null, 2));
	}

	view(): VNode {
		return card('check-log', 'Check log (stored only in this browser)', [
			this.enabled
				? h(
						'div',
						{ className: 'notice warn strong' },
						"The check log is ON. Every sentence Draft§erve sends to the AI, the AI's answers, and what you accept or ignore are being saved in this browser. Turn it off when you're done.",
					)
				: null,
			setting(
				'Record checks',
				'For troubleshooting. The log never leaves this browser unless you download it. Keeps the last 500 entries.',
				checkbox(this.enabled, (on) => {
					ToBackground.setCheckLogEnabled(on)
						.then(() => this.refresh())
						.catch((e) => console.error("Draft§erve couldn't switch the check log:", e));
				}),
			),
			h('div', { className: 'row' }, [
				h('span', { className: 'muted' }, `${count(this.entries, 'entry', 'entries')} saved`),
				h('div', { className: 'buttons' }, [
					button('Download', () => void this.download(), { disabled: this.entries === 0 }),
					button('Clear', () => void ToBackground.clearCheckLog().then(() => this.refresh()), { disabled: this.entries === 0 }),
				]),
			]),
		], { status: `${this.enabled ? 'On' : 'Off'} · ${count(this.entries, 'entry', 'entries')}` });
	}
}
