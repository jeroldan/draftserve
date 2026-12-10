/**
 * @file grammarRules.ts
 * @brief Settings → Grammar rules (advanced) (markdown/archive/46-grammar-checker-rules-and-moby-plan.md, stage C): the
 * Grammar Checker's rules as JSON text, for advanced users. Save checks them first and refuses them with a
 * message naming the problem:
 * - the JSON must be valid, and the rules must pass checkRules (only known fields, word lists that exist, the
 *   built-in fix actions and word checks, patterns that compile);
 * - every regular expression rule is timed on a few test sentences in a worker (ruleTimer.worker.ts); one
 *   slower than SLOW_MS on any of them, or one that doesn't finish, is refused, because it could freeze pages.
 *
 * Reset to the built-in rules removes the saved ones. There is no Import or Export, so rules from a file
 * someone else wrote can't be loaded. Saved rules that can't be read are shown with their problem; the
 * Grammar Checker uses the built-in rules meanwhile (ai/grammarRules.ts).
 */
import { h, type VNode } from 'draftserve-page';
import { builtInRulesText, GRAMMAR_RULES_KEY, readRules, savedRulesText } from '../../ai/grammarRules';
import { GRAMMAR_CHECKER_ENABLED } from '../../ai/grammarStage';
import { button, card } from '../../ui/kit';
import RuleTimer from '../ruleTimer.worker?worker';
import { SLOW_MS, type TimerMessage } from '../ruleTimerShared';
import type { Section } from './section';

/** @brief How long one rule may run on the test sentences before the worker is stopped. */
const STOP_AFTER_MS = 2000;

/**
 * @brief Times every regular expression rule in a worker.
 * @param text The rules, already checked.
 * @return Null when every rule is quick enough, or why the rules are refused.
 */
function timeRules(text: string): Promise<string | null> {
	return new Promise((resolve) => {
		let worker: Worker;
		try {
			worker = new RuleTimer();
		} catch (e) {
			console.error("Draft§erve couldn't start timing the grammar rules:", e);
			resolve(`The rules couldn't be timed, so they weren't saved: ${e instanceof Error ? e.message : String(e)}`);
			return;
		}
		let current = '';
		let timer = 0;
		const finish = (answer: string | null) => {
			clearTimeout(timer);
			worker.terminate();
			resolve(answer);
		};
		const watch = () => {
			clearTimeout(timer);
			timer = window.setTimeout(
				() => finish(current ? `Rule "${current}" didn't finish on a test sentence within ${STOP_AFTER_MS / 1000} seconds, so it could freeze pages. Its pattern needs to be simpler.` : "Timing the rules didn't finish, so they weren't saved."),
				STOP_AFTER_MS,
			);
		};
		worker.onmessage = (event: MessageEvent<TimerMessage>) => {
			const m = event.data;
			if (m.kind === 'rule') {
				current = m.id;
				watch();
			} else if (m.kind === 'error') {
				finish(`The rules couldn't be timed, so they weren't saved: ${m.message}`);
			} else if (m.slow.length > 0) {
				finish(`${m.slow.map((s) => `Rule "${s.id}" took ${s.ms} ms`).join('; ')} on a test sentence (the limit is ${SLOW_MS} ms), so it could slow pages down. Its pattern needs to be simpler.`);
			} else {
				finish(null);
			}
		};
		worker.onerror = (event) => {
			console.error('Timing the grammar rules failed:', event.message);
			finish(`The rules couldn't be timed, so they weren't saved: ${event.message}`);
		};
		watch();
		worker.postMessage({ text });
	});
}

export class GrammarRulesSection implements Section {
	/** @brief The text in the box. */
	private text = '';
	/** @brief Whether the saved rules (rather than the built-in ones) are shown. */
	private saved = false;
	/** @brief Why the saved rules can't be used, when they can't. */
	private savedProblem = '';
	/** @brief The last Save's or Reset's result. */
	private message: { ok: boolean; text: string } | null = null;
	private busy = false;
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.load();
	}

	/** @brief Reads the saved rules, and checks them, so a problem with them is shown. */
	private async load(): Promise<void> {
		try {
			const saved = await savedRulesText();
			this.saved = saved !== null;
			this.text = saved ?? builtInRulesText();
			this.savedProblem = '';
			if (saved !== null) {
				try {
					await readRules(saved);
				} catch (e) {
					this.savedProblem = e instanceof Error ? e.message : String(e);
				}
			}
		} catch (e) {
			console.error("Draft§erve couldn't read the saved grammar rules:", e);
			this.savedProblem = `They couldn't be read: ${e instanceof Error ? e.message : String(e)}`;
		}
		this.redraw();
	}

	/** @brief Checks the rules in the box and saves them, or says why not. */
	private async save(): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.message = null;
		this.redraw();
		try {
			const text = this.text;
			let problem: string | null = null;
			try {
				await readRules(text);
			} catch (e) {
				problem = e instanceof Error ? e.message : String(e);
			}
			problem ??= await timeRules(text);
			if (problem) {
				this.message = { ok: false, text: `Not saved. ${problem}` };
			} else {
				await chrome.storage.local.set({ [GRAMMAR_RULES_KEY]: text });
				this.saved = true;
				this.savedProblem = '';
				this.message = { ok: true, text: 'Saved. The Grammar Checker uses these rules now.' };
			}
		} catch (e) {
			console.error("Draft§erve couldn't save the grammar rules:", e);
			this.message = { ok: false, text: `Not saved: ${e instanceof Error ? e.message : String(e)}` };
		} finally {
			this.busy = false;
			this.redraw();
		}
	}

	/** @brief Removes the saved rules, so the built-in ones are used, after asking. */
	private async reset(): Promise<void> {
		try {
			if (!confirm('Replace the rules with the built-in ones? Your changes to them will be lost.')) return;
			await chrome.storage.local.remove(GRAMMAR_RULES_KEY);
			this.text = builtInRulesText();
			this.saved = false;
			this.savedProblem = '';
			this.message = { ok: true, text: 'Reset. The Grammar Checker uses the built-in rules.' };
		} catch (e) {
			console.error("Draft§erve couldn't reset the grammar rules:", e);
			this.message = { ok: false, text: `Couldn't reset the rules: ${e instanceof Error ? e.message : String(e)}` };
		}
		this.redraw();
	}

	view(): VNode {
		return card('grammar-rules', 'Grammar rules (advanced)', [
			h(
				'p',
				{ className: 'notice warn' },
				'For advanced users. These are the Grammar Checker\'s rules: regular expressions, word lists, messages, and the names of its built-in fixes and word checks. A mistake here can stop rules from working. Save checks the rules first, and "Reset to the built-in rules" undoes every change.',
			),
			GRAMMAR_CHECKER_ENABLED ? null : h('p', { className: 'muted' }, "The Grammar Checker is switched off in this version, so these rules aren't used yet."),
			this.savedProblem
				? h('p', { className: 'notice warn strong' }, `Your saved rules can't be used, so the Grammar Checker uses the built-in rules. ${this.savedProblem}`)
				: null,
			h('p', { className: 'muted' }, this.saved ? 'Showing your saved rules.' : 'Showing the built-in rules.'),
			h('textarea', {
				className: 'rules',
				spellcheck: false,
				value: this.text,
				oninput: (e: Event) => {
					this.text = (e.currentTarget as HTMLTextAreaElement).value;
				},
			}),
			h('div', { className: 'buttons' }, [
				button(this.busy ? 'Checking…' : 'Save', () => void this.save(), { main: true, disabled: this.busy }),
				button('Reset to the built-in rules', () => void this.reset(), { disabled: this.busy }),
			]),
			this.message ? h('p', { className: this.message.ok ? 'ok-text' : 'error-text' }, this.message.text) : null,
		], { status: this.savedProblem ? "Saved rules can't be used" : this.saved ? 'Your saved rules' : 'Built-in rules' });
	}
}
