/**
 * @file checking.ts
 * @brief Settings → Checking: what Draft§erve Desktop checks, and the AI checks that can be switched (markdown/archive/20-central-checking-plan.md). The AI's
 * address and key are set in Draft§erve Desktop, not here.
 *
 * While the Grammar Checker is switched on, it also shows the mode (markdown/archive/46-grammar-checker-rules-and-moby-plan.md,
 * stage D): "Grammar Checker with AI" while the AI checks, "Grammar Checker (local only)" otherwise. While
 * it's switched off, the mode isn't shown, because it would say a checker runs that doesn't.
 */
import { h, type VNode } from 'draftserve-page';
import { type AiSettings, DEFAULT_AI_SETTINGS } from '../../ai/aiStage';
import { GRAMMAR_CHECKER_ENABLED } from '../../ai/grammarStage';
import ToBackground from '../../toBackground';
import { card, checkbox, setting } from '../../ui/kit';
import type { Section } from './section';

export class Checking implements Section {
	private settings: AiSettings = structuredClone(DEFAULT_AI_SETTINGS);
	private message: { text: string; ok: boolean } | null = null;
	/** @brief Whether the AI checks grammar now (null: not known yet). */
	private aiInUse: boolean | null = null;
	private redraw: () => void = () => undefined;

	start(redraw: () => void): void {
		this.redraw = redraw;
		void this.load();
	}

	/** @brief Reads the AI settings. */
	private async load(): Promise<void> {
		try {
			this.settings = await ToBackground.getAiSettings();
			this.redraw();
		} catch (e) {
			console.error("Draft§erve couldn't read the AI settings:", e);
		}
		if (!GRAMMAR_CHECKER_ENABLED) return;
		try {
			this.aiInUse = (await ToBackground.getAiStatus()).contextChecker === 'cloud';
			this.redraw();
		} catch (e) {
			console.error("Draft§erve couldn't ask whether the AI checks grammar:", e);
		}
	}

	/** @brief Saves the punctuation switch at once (no Save button). */
	private async setPunctuation(on: boolean): Promise<void> {
		this.settings = { ...this.settings, checks: { ...this.settings.checks, punctuation: on } };
		try {
			await ToBackground.setAiSettings(this.settings);
			this.message = { text: 'Saved.', ok: true };
		} catch (e) {
			this.message = { text: String(e), ok: false };
		}
		this.redraw();
	}

	view(): VNode {
		return card('ai', 'Checking', [
			h('p', { className: 'muted' }, 'Draft§erve Desktop does all the checking on this PC: spelling first, then grammar. It must be running.'),
			h('div', { className: 'setting-text' }, [
				h('h3', {}, 'Grammar'),
				GRAMMAR_CHECKER_ENABLED && this.aiInUse !== null
					? h('p', { className: 'notice strong' }, this.aiInUse ? 'Grammar Checker with AI' : 'Grammar Checker (local only)')
					: null,
				h(
					'p',
					{ className: 'muted' },
					"After spelling, the AI checks each sentence, when Draft§erve Desktop lets browsers use it. The AI is set up in Draft§erve Desktop's Settings → AI connection: a local AI server, or a cloud service (sentences then leave this PC). Without it, only spelling is checked.",
				),
			]),
			h('div', { className: 'divided', id: 'what-to-check' }, [
				h('h3', { className: 'sub-title' }, 'AI checks'),
				setting(
					'Punctuation suggestions',
					'Commas and hyphens: "eligible, so", "several-hour nap". Uses a second AI call per sentence.',
					checkbox(this.settings.checks.punctuation, (on) => void this.setPunctuation(on)),
				),
			]),
			this.message
				? h('div', { className: 'row', style: { justifyContent: 'flex-end' } }, [
						h('span', { className: this.message.ok ? 'ok-text' : 'error-text' }, this.message.text),
					])
				: null,
		], { status: this.aiInUse === null ? '' : `${this.aiInUse ? 'AI on' : 'AI off: spelling only'} · Punctuation suggestions ${this.settings.checks.punctuation ? 'on' : 'off'}` });
	}
}
