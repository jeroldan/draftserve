/**
 * @file flagged.ts
 * @brief Settings → Flagged findings (flagged.ts): findings flagged as wrong with "Flag for review",
 * kept only in this browser, with which checker made each one, as Draft§erve Desktop's Flagged list
 * shows it (markdown/archive/38-own-code-plan.md; the user's choice, 2026-11-03).
 */
import { checkerLabel, h, type VNode } from 'draftserve-page';
import { FLAGGED_KEY, type FlaggedFinding, getFlagged, setFlagged } from '../../flagged';
import { button, card, count, download, onStorageChange } from '../../ui/kit';
import type { Section } from './section';

/** @brief Which checker made a finding, as the Flagged list shows it (in the page package since 0.14.3, so the
 * cards use the same label; kept here for this file's users). */
export { checkerLabel };

/**
 * @brief The sentence split around the flagged words, so they can be shown in bold.
 * @param f The flag.
 */
function around(f: FlaggedFinding): [string, string, string] {
	const at = f.flagged ? f.sentence.indexOf(f.flagged) : -1;
	if (at < 0) return [f.sentence, '', ''];
	return [f.sentence.slice(0, at), f.flagged, f.sentence.slice(at + f.flagged.length)];
}

export class FlaggedSection implements Section {
	private flags: FlaggedFinding[] = [];
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.refresh();
		// Stay current when a finding is flagged in another tab while this page is open.
		onStorageChange((keys) => {
			if (keys.includes(FLAGGED_KEY)) void this.refresh();
		});
	}

	/** @brief Reads the flags. */
	private async refresh(): Promise<void> {
		try {
			this.flags = await getFlagged();
			this.redraw();
		} catch (e) {
			console.error("Draft§erve couldn't read the flagged findings:", e);
		}
	}

	/** @brief Saves the flags without these, then reads them again. */
	private async keep(flags: FlaggedFinding[]): Promise<void> {
		try {
			await setFlagged(flags);
		} catch (e) {
			console.error("Draft§erve couldn't save the flagged findings:", e);
		}
		await this.refresh();
	}

	view(): VNode {
		const fixes = (f: FlaggedFinding) => (f.suggestions.length ? f.suggestions.map((s) => `"${s}"`).join(', ') : 'no fix');
		return card('flagged', 'Flagged findings (stored only in this browser)', [
			h(
				'p',
				{ className: 'muted' },
				'Findings you marked with "Flag for review" on a suggestion card because you think they\'re wrong. Download the list to have the rules checked and fixed. Keeps the last 500.',
			),
			this.flags.length === 0
				? null
				: h(
						'ul',
						{ className: 'list' },
						[...this.flags].reverse().map((f) => {
							const [before, word, after] = around(f);
							const by = checkerLabel(f.checker);
							return h('li', { className: 'item' }, [
								h('div', { className: 'item-body' }, [
									h('span', {}, [before, word ? h('span', { className: 'flagged-word' }, word) : null, after]),
									h('span', { className: 'muted' }, `${f.source}${by ? ` · ${by}` : ''} · ${f.category}: "${f.flagged}" → ${fixes(f)} · ${f.reason}`),
									f.note ? h('span', { className: 'muted', style: { color: 'inherit' } }, `Your note: ${f.note}`) : null,
									h('span', { className: 'muted' }, `${new Date(f.time).toLocaleString()} · ${f.host}`),
								]),
								button('Remove', () => void this.keep(this.flags.filter((x) => x !== f))),
							]);
						}),
					),
			h('div', { className: 'row' }, [
				h('span', { className: 'muted' }, `${this.flags.length} flagged`),
				h('div', { className: 'buttons' }, [
					button(
						'Download',
						() => download(`draftserve-flagged-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, JSON.stringify(this.flags, null, 2)),
						{ disabled: this.flags.length === 0 },
					),
					button('Clear', () => void this.keep([]), { disabled: this.flags.length === 0 }),
				]),
			]),
		], { status: this.flags.length === 0 ? 'None' : count(this.flags.length, 'finding', 'findings') });
	}
}
