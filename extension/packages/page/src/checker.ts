/**
 * @file checker.ts
 * @brief Draft§erve on a page (markdown/archive/38-own-code-plan.md): keeps the text boxes it was given
 * checked, and draws what was found.
 *
 * - Checks: after the writer stops typing for the delay set in Settings (Options → General →
 *   Delay), each visible box's text is sent for checking; one round at a time.
 * - Draws: on every change on the page (typing, scrolling, resizing) and once a second (some
 *   editors don't tell anyone they changed), the last findings are placed in the boxes' current
 *   text (spans.ts) and drawn: the underlines, the open card and the badge and panel.
 */
import Assistant, { type AssistantActions } from './assistant';
import type { FlagReport } from './card';
import { CardTiming } from './cardTiming';
import { fieldLanguage, fieldText, isVisible, scrollingAncestors } from './fields';
import type { LintOptions, PageLint, PageLintGroups, PageSuggestion } from './lint';
import { type Mark, marksFor } from './marks';
import { lintForText } from './spans';
import { dropMirror } from './textRanges';
import { Underlines } from './underlines';

/** @brief What the page code does for the checker. */
export type CheckerActions = {
	/** Ignore a finding by its hash. */
	ignoreLint?: (hash: string) => Promise<void>;
	/** The typing pause before checking, in ms. */
	getDelay?: () => Promise<number>;
	/** The editing pause after an accept or ignore, in ms (markdown/archive/50-editing-pause-plan.md). */
	getEditPause?: () => Promise<number>;
	/** Open Settings, at a section id when given ('check-log', 'flagged', …). */
	openOptions?: (section?: string) => Promise<void>;
	addToUserDictionary?: (words: string[]) => Promise<void>;
	/** Open a web search for this query in a new tab ("See rule reference"). */
	lookUp?: (query: string) => void;
	/** Save a finding the writer disagrees with ("Flag for review"). */
	flagFinding?: (report: FlagReport) => Promise<void>;
	/** The writer accepted or ignored an issue (for the browser's check log). */
	onLintEvent?: (event: 'accept' | 'ignore', lint: PageLint, rule: string, replacement?: string) => void;
} & Omit<AssistantActions, 'isChecked'>;

/** @brief Asks for a text's findings. */
export type CheckText = (text: string, domain: string, options?: LintOptions) => Promise<PageLintGroups>;

/** @brief Events on a checked box that mean it may have changed. */
const FIELD_EVENTS = ['focus', 'keyup', 'keydown', 'paste', 'change', 'scroll', 'input'];
/** @brief Events on the window that mean boxes may have changed or moved. */
const WINDOW_EVENTS = ['resize', 'scroll', 'keyup', 'keydown', 'input', 'compositionend', 'selectionchange'];
/** @brief The longest text checked, in characters. */
const MAX_TEXT = 120_000;
/** @brief How often everything is redrawn anyway, in ms. */
const TICK_MS = 1000;
/** @brief The editing pause until Settings answer, in ms (the default of Settings → General → Editing pause). */
const DEFAULT_EDIT_PAUSE_MS = 5000;
/** @brief How soon to look again while a card is open or the mouse is on an underline, in ms. */
const BUSY_RETRY_MS = 500;

export class PageChecker {
	private readonly fields = new Set<Node>();
	private readonly scrollers = new Set<Element>();
	private readonly observers = new Map<Node, MutationObserver>();
	private readonly underlines = new Underlines();
	private readonly cards: CardTiming;
	private readonly assistant: Assistant;
	/** The last findings, per box. */
	private found: { field: HTMLElement; lints: PageLintGroups }[] = [];
	private marks: Mark[] = [];
	/** The round of checks running now. */
	private checking: Promise<unknown> | null = null;
	private drawQueued = false;
	private delayTimer: number | null = null;
	private lastChangeAt = 0;
	private stopped = false;
	/** No new check starts before this time (ms): the editing pause after an accept or ignore
	 * (markdown/archive/50-editing-pause-plan.md). */
	private holdUntil = 0;
	/** The last editing pause Settings gave, in ms. */
	private editPauseMs = DEFAULT_EDIT_PAUSE_MS;
	/** Findings ignored on this page since it loaded, by hash. They are left out at once, so an
	 * ignore needs no new check, and an older round can't draw them again. */
	private readonly ignoredHere = new Set<string>();
	private readonly changed = () => {
		this.lastChangeAt = Date.now();
		this.update();
	};

	/**
	 * @param check Asks for a text's findings.
	 * @param actions What the page code does.
	 */
	constructor(
		private readonly check: CheckText,
		private readonly actions: CheckerActions,
	) {
		this.assistant = new Assistant({ ...actions, isChecked: (field) => this.isChecked(field) });
		this.cards = new CardTiming({
			openPanel: (source) => this.assistant.openPanel(source),
			openOptions: actions.openOptions,
			addToUserDictionary: actions.addToUserDictionary,
			lookUp: actions.lookUp,
			flagFinding: actions.flagFinding,
		});
		const tick = () => {
			if (this.stopped) return;
			this.update();
			setTimeout(tick, TICK_MS);
		};
		tick();
		for (const e of WINDOW_EVENTS) window.addEventListener(e, this.changed);
	}

	/** @brief Draw now and check after the typing pause. */
	update(): void {
		if (this.stopped) return;
		this.queueDraw();
		void this.checkSoon();
	}

	/** @brief The site's on/off setting changed (from the badge or the toolbar popup). */
	siteStatusChanged(): void {
		if (this.stopped) return;
		this.assistant.recheckEnabled();
		this.update();
	}

	/**
	 * @brief Whether a field is checked: it is one of the boxes, or holds one or is inside one (rich
	 * editors check each paragraph).
	 */
	isChecked(field: HTMLElement): boolean {
		for (const f of this.fields) if (f === field || field.contains(f) || f.contains(field)) return true;
		return false;
	}

	/** @brief The page's warnings or reminders changed. */
	noticesChanged(): void {
		if (!this.stopped) this.assistant.refresh();
	}

	/** @brief This copy lost contact with the extension (it was updated or reloaded): the underlines
	 * go, and the badge and panel say to reload the page. */
	outdated(): void {
		this.stopped = true;
		this.found = [];
		this.clearDrawing();
		this.assistant.markOutdated();
	}

	/** @brief Stops for good and removes everything drawn (a newer copy took over the page). */
	stop(): void {
		this.stopped = true;
		this.fields.clear();
		for (const o of this.observers.values()) o.disconnect();
		this.observers.clear();
		this.found = [];
		this.clearDrawing();
		this.assistant.stop();
	}

	/** @brief Removes the underlines and the card. */
	private clearDrawing(): void {
		this.marks = [];
		this.underlines.render([]);
		this.cards.update([]);
	}

	/**
	 * @brief Starts checking a box.
	 * @param field A textarea, input, or editable element (or a paragraph in a rich editor).
	 */
	addTarget(field: Node): void {
		if (this.fields.has(field)) return;
		this.fields.add(field);
		for (const e of FIELD_EVENTS) field.addEventListener(e, this.changed);
		const observer = new MutationObserver(this.changed);
		const watched = field instanceof Element ? field : field.parentElement;
		if (watched) observer.observe(watched, { subtree: true, characterData: true });
		this.observers.set(field, observer);
		for (const el of scrollingAncestors(field)) {
			if (this.scrollers.has(el)) continue;
			this.scrollers.add(el);
			el.addEventListener('scroll', this.changed, { capture: true, passive: true });
		}
		this.update();
	}

	/**
	 * @brief Stops checking a box.
	 * @param field The box.
	 */
	removeTarget(field: Node): void {
		if (!this.release(field)) return;
		this.update();
	}

	/**
	 * @brief Lets go of a box: its listeners, its observer and its mirror.
	 * @param field The box.
	 * @return False when the box wasn't checked.
	 */
	private release(field: Node): boolean {
		if (!this.fields.delete(field)) return false;
		for (const e of FIELD_EVENTS) field.removeEventListener(e, this.changed);
		this.observers.get(field)?.disconnect();
		this.observers.delete(field);
		if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) dropMirror(field);
		return true;
	}

	/**
	 * @brief Lets go of the boxes and scrolling areas the page removed, so the browser can free them
	 * (markdown/archive/48-memory-use-plan.md, C3). `isVisible` leaves removed boxes out of each check, so
	 * `checkField` never saw them, and pages that replace their boxes (chat apps, web mail) kept
	 * more of them each hour.
	 */
	private dropRemoved(): void {
		try {
			for (const field of [...this.fields]) if (!field.isConnected) this.release(field);
			for (const el of [...this.scrollers]) {
				if (el.isConnected) continue;
				el.removeEventListener('scroll', this.changed, { capture: true });
				this.scrollers.delete(el);
			}
		} catch (e) {
			console.error('Draft§erve: letting go of removed boxes failed:', e);
		}
	}

	/**
	 * @brief Starts the editing pause: no new check until it ends (markdown/archive/50-editing-pause-plan.md).
	 * Called after each accept and ignore, so each one starts the pause again.
	 */
	private hold(): void {
		try {
			this.holdUntil = Date.now() + this.editPauseMs;
			const startedAt = Date.now();
			this.actions
				.getEditPause?.()
				.then((pause) => {
					this.editPauseMs = pause;
					this.holdUntil = Math.max(this.holdUntil, startedAt + pause);
				})
				.catch((e) => console.error("Draft§erve couldn't read the editing pause:", e));
		} catch (e) {
			console.error("Draft§erve couldn't start the editing pause:", e);
		}
	}

	/** @brief The marks drawn last. */
	getMarks(): Mark[] {
		return this.marks;
	}

	/**
	 * @brief Checks the visible boxes once the writer has paused typing for the set delay.
	 * @param now Check right away, after any round already running (after Ignore, say, so an older
	 * round can't finish last and redraw what was just ignored).
	 */
	async checkSoon(now = false): Promise<void> {
		try {
			const delay = (await this.actions.getDelay?.()) ?? 0;
			// The editing pause, or a card open or the mouse on an underline: no new check yet. The
			// underlines are still drawn, so they move with the text (markdown/archive/50-editing-pause-plan.md). Asked after
			// the first wait, so an accept that just changed the text has started its pause.
			if (!now) {
				const heldFor = this.holdUntil - Date.now();
				const busy = this.cards.isBusy();
				if (heldFor > 0 || busy) {
					if (this.delayTimer != null) window.clearTimeout(this.delayTimer);
					this.delayTimer = window.setTimeout(() => {
						this.delayTimer = null;
						void this.checkSoon();
					}, Math.max(heldFor, busy ? BUSY_RETRY_MS : 0));
					return;
				}
			}
			const wait = delay - (Date.now() - this.lastChangeAt);
			if (!now && delay > 0 && wait > 0) {
				if (this.delayTimer != null) window.clearTimeout(this.delayTimer);
				this.delayTimer = window.setTimeout(() => {
					this.delayTimer = null;
					void this.checkSoon();
				}, wait);
				return;
			}
			if (this.delayTimer != null) window.clearTimeout(this.delayTimer);
			this.delayTimer = null;
			if (this.checking) {
				if (!now) return;
				await this.checking.catch(() => undefined);
				return this.checkSoon(true);
			}
			this.dropRemoved();
			if (this.fields.size === 0) return;
			const round = Promise.all([...this.fields].filter(isVisible).map((f) => this.checkField(f)));
			this.checking = round;
			const results = await round.finally(() => {
				if (this.checking === round) this.checking = null;
			});
			this.found = results.filter((r): r is { field: HTMLElement; lints: PageLintGroups } => r != null);
			this.queueDraw();
		} catch (e) {
			console.error('Draft§erve: checking the page failed:', e);
		}
	}

	/**
	 * @brief Checks one box.
	 * @param field The box.
	 * @return Its findings, or null when it left the page or has no text to check.
	 */
	private async checkField(field: Node): Promise<{ field: HTMLElement; lints: PageLintGroups } | null> {
		if (!document.contains(field)) {
			this.removeTarget(field);
			return null;
		}
		const { text, byLines, lineBreaks } = fieldText(field);
		if (!text || text.length > MAX_TEXT) return null;
		let lints = await this.check(text, window.location.hostname, { language: fieldLanguage(field) });
		if (byLines) {
			// A code editor's lines are read with a line break after each; its DOM has none, so the
			// findings move back by the breaks before them.
			lints = structuredClone(lints);
			for (const list of Object.values(lints)) {
				for (const l of list) {
					const breaksBefore = (at: number) => {
						const i = lineBreaks.findIndex((b) => b > at);
						return i < 0 ? lineBreaks.length : i;
					};
					const start = breaksBefore(l.span.start);
					const end = breaksBefore(l.span.end);
					l.span = { start: l.span.start - start, end: l.span.end - end };
				}
			}
		}
		return { field: field as HTMLElement, lints };
	}

	/** @brief Draws on the next frame (several requests in one frame draw once). */
	private queueDraw(): void {
		if (this.stopped || this.drawQueued) return;
		this.drawQueued = true;
		requestAnimationFrame(() => {
			this.drawQueued = false;
			if (this.stopped) return;
			try {
				this.marks = this.found.flatMap(({ field, lints }) => this.marksIn(field, lints));
				this.underlines.render(this.marks);
				this.cards.update(this.marks);
				this.assistant.update(this.marks);
			} catch (e) {
				console.error('Draft§erve: drawing the findings failed:', e);
			}
		});
	}

	/**
	 * @brief The marks for a box's findings, placed in its current text.
	 * @param field The box.
	 * @param lints Its findings, by rule group.
	 */
	private marksIn(field: HTMLElement, lints: PageLintGroups): Mark[] {
		const { text, byLines } = fieldText(field);
		if (text == null) return [];
		return Object.entries(lints).flatMap(([rule, list]) =>
			list.flatMap((lint) => {
				// A code editor's text can't be matched edit by edit; its findings show only on the
				// text they were made for.
				if (this.ignoredHere.has(lint.context_hash)) return [];
				const placed = byLines ? (lint.source === text ? lint : null) : lintForText(lint, text);
				if (!placed) return [];
				return marksFor(field, placed, rule, {
					ignoreLint: this.actions.ignoreLint
						? async (hash, options) => {
								// Hidden at once, with no new check (markdown/archive/50-editing-pause-plan.md).
								this.ignoredHere.add(hash);
								this.hold();
								this.queueDraw();
								// A flag hides the finding but isn't counted (markdown/archive/54-sentence-errors-and-flag-for-review-plan.md, decision 4).
								if (options?.record !== false) this.actions.onLintEvent?.('ignore', placed, rule);
								await this.actions.ignoreLint!(hash);
							}
						: undefined,
					onApply: (l: PageLint, s: PageSuggestion) => {
						this.hold();
						this.actions.onLintEvent?.('accept', l, rule, s.replacement_text);
					},
				});
			}),
		);
	}
}
