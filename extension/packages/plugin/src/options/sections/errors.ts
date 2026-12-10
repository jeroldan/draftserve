/**
 * @file errors.ts
 * @brief Settings → Error log (errorLog.ts): problems Draft§erve ran into, newest first, to copy
 * or download for support.
 */
import { h, type VNode } from 'draftserve-page';
import { clearErrors, ERROR_LOG_KEY, type ErrorLogEntry, errorsAsText, readErrors } from '../../errorLog';
import { ago, button, card, count, download, fileStamp, onStorageChange } from '../../ui/kit';
import type { Section } from './section';

export class ErrorsSection implements Section {
	private entries: ErrorLogEntry[] = [];
	private copied = false;
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.refresh();
		// Stay current if something is logged while this page is open.
		onStorageChange((keys) => {
			if (keys.includes(ERROR_LOG_KEY)) void this.refresh();
		});
	}

	/** @brief Reads the log, newest first. */
	private async refresh(): Promise<void> {
		try {
			this.entries = (await readErrors()).slice().reverse();
			this.redraw();
		} catch (e) {
			console.error("Draft§erve couldn't read the error log:", e);
		}
	}

	/** @brief Copies the whole log as text, to paste into a message to support. */
	private async copy(): Promise<void> {
		try {
			await navigator.clipboard.writeText(errorsAsText(await readErrors()));
			this.copied = true;
			this.redraw();
			setTimeout(() => {
				this.copied = false;
				this.redraw();
			}, 2000);
		} catch (e) {
			console.error("Draft§erve couldn't copy the error log:", e);
		}
	}

	view(): VNode {
		const none = this.entries.length === 0;
		return card('errors', 'Error log (stored only in this browser)', [
			h(
				'p',
				{ className: 'muted' },
				'Problems Draft§erve ran into, with what it found, newest first. Copy it to send to support. Keeps the last 200 entries.',
			),
			h('div', { className: 'row' }, [
				h('span', { className: 'muted' }, count(this.entries.length, 'entry', 'entries')),
				h('div', { className: 'buttons' }, [
					button(this.copied ? 'Copied' : 'Copy', () => void this.copy(), { disabled: none }),
					button(
						'Download',
						() => void readErrors().then((all) => download(`draftserve-error-log-${fileStamp()}.json`, JSON.stringify(all, null, 2))),
						{ disabled: none },
					),
					button('Clear', () => void clearErrors().then(() => this.refresh()), { disabled: none }),
				]),
			]),
			none
				? null
				: h(
						'ul',
						{ className: 'list scroll' },
						this.entries.map((e) =>
							h('li', { className: 'item' }, [
								h('div', { className: 'item-body', style: { width: '100%' } }, [
									h('div', { className: 'row' }, [
										h('b', {}, e.what),
										h('span', { className: 'muted', style: { flexShrink: '0' } }, new Date(e.time).toLocaleString()),
									]),
									e.page ? h('div', { className: 'muted break' }, e.page) : null,
									e.details ? h('pre', {}, JSON.stringify(e.details, null, 2)) : null,
								]),
							]),
						),
					),
		], { status: this.entries.length === 0 ? 'No entries' : `${count(this.entries.length, 'entry', 'entries')} · newest ${ago(this.entries[0].time)}` });
	}
}
