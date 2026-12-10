/**
 * @file general.ts
 * @brief Settings → General: the rule reference search engine, whether new sites are checked, the
 * typing pause, the list of sites turned on, and the personal dictionary.
 *
 * A setting is saved when it's changed here, never on opening the page. Saving on opening wrote the
 * built-in values before the stored ones were read, and could overwrite a change that had just
 * arrived from Draft§erve Desktop's sync, which then passed the old value on (2026-10-24).
 */
import { DEFAULT_LOOKUP_ENGINE, h, LOOKUP_ENGINES, type VNode } from 'draftserve-page';
import ToBackground from '../../toBackground';
import { DEFAULT_SUGGESTION_SERVICE, SUGGESTION_SERVICE_KEY } from '../../ai/suggestionData';
import { button, card, checkbox, download, setting } from '../../ui/kit';
import type { Section } from './section';

/**
 * @brief The dictionary's words from the text box: one per line, without blank lines.
 * @param text The box's text.
 */
export function wordsFromText(text: string): string[] {
	return text
		.split('\n')
		.map((w) => w.trim())
		.filter((w) => w.length > 0);
}

export class General implements Section {
	private engine: string = DEFAULT_LOOKUP_ENGINE;
	private onByDefault = false;
	private delay = 0;
	/** The editing pause after an accept or ignore, in ms (markdown/archive/50-editing-pause-plan.md). */
	private editPause = 5000;
	private dictionary = '';
	/** The suggestion service's address; empty means the default (markdown/archive/53-suggestion-metrics-plan.md, step 6). */
	private suggestionService = '';
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.load();
	}

	/** @brief Reads the stored values. */
	private async load(): Promise<void> {
		try {
			const [{ lookupEngine, [SUGGESTION_SERVICE_KEY]: service }, onByDefault, delay, editPause, words] = await Promise.all([
				chrome.storage.local.get({ lookupEngine: DEFAULT_LOOKUP_ENGINE, [SUGGESTION_SERVICE_KEY]: '' }),
				ToBackground.getDefaultEnabled(),
				ToBackground.getDelay(),
				ToBackground.getEditPause(),
				ToBackground.getUserDictionary(),
			]);
			this.engine = lookupEngine;
			this.suggestionService = typeof service === 'string' ? service : '';
			this.onByDefault = onByDefault;
			this.delay = delay;
			this.editPause = editPause;
			this.dictionary = words.toSorted().map((w) => w.trim()).join('\n');
			this.redraw();
		} catch (e) {
			console.error("Draft§erve couldn't read the general settings:", e);
		}
	}

	/** @brief Downloads the sites turned on, as JSON. */
	private async exportSites(): Promise<void> {
		try {
			download('enabled-domains.json', JSON.stringify(await ToBackground.getEnabledDomains(), null, 2), 'application/json;charset=utf-8');
		} catch (e) {
			console.error("Draft§erve couldn't export the sites:", e);
		}
	}

	view(): VNode {
		return card('general', 'General', [
			setting(
				'Rule Reference Search Engine',
				'"See rule reference" on a suggestion card or in the issue list searches the web for the grammar rule behind it. Only the search words are sent, when you click.',
				h(
					'select',
					{
						className: 'w-44',
						value: this.engine,
						onchange: (e: Event) => {
							this.engine = (e.currentTarget as HTMLSelectElement).value;
							void chrome.storage.local.set({ lookupEngine: this.engine });
						},
					},
					Object.entries(LOOKUP_ENGINES).map(([id, engine]) => h('option', { value: id }, engine.label)),
				),
				'lookup',
			),
			setting(
				'Enable on New Sites by Default',
				'With browser spell-check on, some web apps may behave abnormally.',
				checkbox(this.onByDefault, (on) => {
					this.onByDefault = on;
					void ToBackground.setDefaultEnabled(on);
				}),
				'sites',
			),
			setting(
				'Delay',
				'Wait this many milliseconds after typing stops before refreshing highlights.',
				h('input', {
					type: 'number',
					min: '0',
					step: '50',
					className: 'field w-44',
					value: String(this.delay),
					oninput: (e: Event) => {
						const value = Number((e.currentTarget as HTMLInputElement).value);
						if (!Number.isFinite(value)) return;
						this.delay = value;
						void ToBackground.setDelay(value);
					},
				}),
			),
			setting(
				'Editing pause',
				'Wait this many milliseconds after you accept or ignore a fix before checking again.',
				h('input', {
					type: 'number',
					min: '0',
					step: '500',
					className: 'field w-44',
					value: String(this.editPause),
					oninput: (e: Event) => {
						const value = Number((e.currentTarget as HTMLInputElement).value);
						if (!Number.isFinite(value)) return;
						this.editPause = value;
						void ToBackground.setEditPause(value);
					},
				}),
			),
			setting(
				'Suggestion service',
				`Where your Accept and Ignore responses are sent, to measure each Grammar Checker rule. Empty means ${DEFAULT_SUGGESTION_SERVICE} (Draft§erve Desktop's PC). On another computer, type that PC's address, for example http://my-pc:8098.`,
				h('input', {
					type: 'text',
					className: 'field w-44',
					placeholder: DEFAULT_SUGGESTION_SERVICE,
					value: this.suggestionService,
					onchange: (e: Event) => {
						this.suggestionService = (e.currentTarget as HTMLInputElement).value.trim();
						void chrome.storage.local.set({ [SUGGESTION_SERVICE_KEY]: this.suggestionService });
					},
				}),
			),
			setting('Export Enabled Domains', 'Downloads JSON of domains explicitly enabled.', button('Export JSON', () => void this.exportSites())),
			setting(
				'User Dictionary',
				'Each word should be on its own line.',
				h('textarea', {
					className: 'dictionary',
					value: this.dictionary,
					oninput: (e: Event) => {
						const text = (e.currentTarget as HTMLTextAreaElement).value;
						if (text === this.dictionary) return;
						this.dictionary = text;
						void ToBackground.setUserDictionary(wordsFromText(text));
					},
				}),
			),
		], { status: `${this.onByDefault ? 'On for new sites' : 'Off for new sites'} · Rule search: ${LOOKUP_ENGINES[this.engine as keyof typeof LOOKUP_ENGINES]?.label ?? this.engine}` });
	}
}
