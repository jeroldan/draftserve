/*
 * DraftServe: the field badge and side panel (see the UI rules in .claude/CLAUDE.md).
 *
 * Badge: bottom-right corner of the active field; drag it to move it (remembered per site). A count circle at rest; on
 * hover it grows into a pill with "turn off on this site", "open panel" and
 * the count. Green check when clean, three small bobbing dots while the AI is checking, gray
 * when the AI is offline (spelling still works).
 *
 * Panel: tabs per category with counts, "Accept all", and one card per issue
 * with a sentence preview, Accept and Ignore.
 */

import { h, Surface, topLayerParent, type VNode } from './dom';
import draftserveIcon from './draftserveIcon';
import { isVisible } from './fields';
import { ICONS as LINE_ICONS } from './icons';
import { type PageLint, SuggestionKind } from './lint';
import type { Mark } from './marks';
import {
	CATEGORIES,
	CATEGORY_ORDER,
	type CategoryId,
	categoryOf,
	isAiRule,
	severityOf,
	findingTagTitle,
	shortFindingTag,
} from './category';
import { FLAG_FORM_CSS, type FlagReport, flagForm, flagReportFor } from './card';
import { lookupQueryForLint } from './lookup';

export type AiStatus = {
	state: 'off' | 'ok' | 'offline' | 'unauthorized' | 'no-token';
	pending: number;
	/** The browser's check log is recording (shown as a warning on the badge and panel). */
	logging?: boolean;
	/** What's wrong with the AI (paused or slow), in words for the user. */
	message?: string;
	/** Set when Draft§erve Desktop can't check: what's wrong and what to do. */
	checkerMessage?: string;
	/** Whether the AI checks grammar now ('cloud', through Draft§erve Desktop) or nothing does
	 * (null; markdown/archive/23-remove-grammar-model-plan.md). The AI's state and messages apply only while
	 * it's in use. */
	contextChecker?: 'cloud' | null;
};

/**
 * A warning (another checker is on this page) or a standing reminder (a setting changed because of
 * one). Shown as the orange dot on the badge and a line in the panel. Plain data, so the toolbar
 * popup can show the same list.
 */
export type Notice = {
	id: string;
	text: string;
	/** `turnsOff`: the button turns Draft§erve off here, so the badge goes at once (as with its power button). */
	buttons: { id: string; label: string; turnsOff?: boolean }[];
	/** Put the buttons on their own line under the text. */
	buttonsBelow?: boolean;
};

/** The panel's place and (once the user resizes it) size, remembered across pages. */
export type PanelPosition = { left: number; top: number; width?: number; height?: number };

/** How far the user dragged the badge from its usual place (the field's bottom-right corner). */
export type BadgeOffset = { dx: number; dy: number };

export type AssistantActions = {
	/** Where the user dragged the badge on this site (remembered across pages and sessions). */
	getBadgeOffset?: () => Promise<BadgeOffset | null>;
	setBadgeOffset?: (offset: BadgeOffset) => Promise<void>;
	/** Where the user last dragged the panel (remembered across pages and sessions). */
	getPanelPosition?: () => Promise<PanelPosition | null>;
	setPanelPosition?: (pos: PanelPosition) => Promise<void>;
	getAiStatus?: () => Promise<AiStatus>;
	isEnabledHere?: () => Promise<boolean>;
	disableOnSite?: () => Promise<void>;
	openOptions?: (section?: string) => Promise<void>;
	/** Open a web search on the rule behind a finding ("See rule reference"). */
	lookUp?: (query: string) => void;
	/** Save a finding the writer disagrees with ("Flag for review", Settings → Flagged findings;
	 * markdown/archive/54-sentence-errors-and-flag-for-review-plan.md, step B2). */
	flagFinding?: (report: FlagReport) => Promise<void>;
	/** Whether Draft§erve checks this field (the badge appears only on fields it checks). */
	isChecked?: (field: HTMLElement) => boolean;
	/** Warnings and reminders for this page (see Notice). */
	getNotices?: () => Notice[];
	runNotice?: (noticeId: string, buttonId: string) => void;
};

/** "suggestions" collects every optional (style) item, in its own tab;
 * the category tabs show errors only. */
type Tab = 'all' | 'suggestions' | CategoryId;

/** One issue, with every on-screen box it covers (a lint can wrap across lines). */
type Issue = { lint: PageLint; box: Mark };

const ICONS = {
	power: LINE_ICONS.power,
	logo: draftserveIcon,
	check: LINE_ICONS.check,
	close: LINE_ICONS.close,
};

/** Children list without the optional (undefined) entries. */
function kids(...nodes: (VNode | string | undefined)[]): (VNode | string)[] {
	return nodes.filter((n): n is VNode | string => n != null);
}

const STATUS_POLL_MS = 1500;
const PANEL_WIDTH = 380;
const PANEL_MIN_WIDTH = 300;
const PANEL_MIN_HEIGHT = 240;

export default class Assistant {
	private renderBox: Surface;
	private actions: AssistantActions;
	private boxes: Mark[] = [];
	private active: HTMLElement | null = null;
	private hover = false;
	private panelOpen = false;
	private tab: Tab = 'all';
	/** The finding (its context hash) whose "Flag for review" form is open, kept across redraws (step B2). */
	private flagFormFor: string | null = null;
	private hidden = false;
	private aiStatus: AiStatus | null = null;
	private statusAt = 0;
	private enabledHere: boolean | null = null;
	/** Saved drag position, or null to place the panel beside the field. */
	private panelPos: PanelPosition | null = null;
	/** Where the panel was last drawn (the starting point of a drag). */
	private drawnPos: Required<PanelPosition> = { left: 0, top: 0, width: PANEL_WIDTH, height: 0 };
	private badgeOffset: BadgeOffset = { dx: 0, dy: 0 };
	/** True from a badge drag's release until its click event has passed (a drag isn't a click). */
	private justDragged = false;
	private draggingBadge = false;
	/** The extension was updated and this copy lost contact with it: only OUTDATED_TEXT is shown. */
	private outdated = false;
	/** Out of date, and the user clicked or typed in a checked field: the bar under it shows. */
	private outdatedBar = false;

	constructor(actions: AssistantActions) {
		this.actions = actions;
		this.renderBox = new Surface(topLayerParent);
		const host = this.renderBox.element;
		host.popover = 'manual';
		host.style.pointerEvents = 'none';
		host.style.border = 'none';
		host.style.background = 'transparent';
		host.style.padding = '0';
		host.style.margin = '0';
		host.style.overflow = 'visible';

		actions.getPanelPosition?.().then((pos) => {
			this.panelPos = pos;
		});
		actions.getBadgeOffset?.().then((o) => {
			if (o && Number.isFinite(o.dx) && Number.isFinite(o.dy)) {
				this.badgeOffset = o;
				this.render();
			}
		});

		document.addEventListener('focusin', (e) => this.onFocus(e.target as Node | null), true);
		// A field can have the focus before Draft§erve starts (a page that puts the cursor in its
		// text box as it loads). No focus event comes for it, so take it as focused now; otherwise
		// the badge only appeared with the first underline, and never while the checker was down.
		this.onFocus(document.activeElement);
		window.addEventListener('keydown', (e) => {
			if (e.key === 'Escape' && this.panelOpen) {
				this.panelOpen = false;
				this.render();
			}
		});
	}

	/** Called by LintFramework after every render with all current lint boxes. */
	public update(boxes: Mark[]) {
		this.boxes = boxes;
		if (!this.active) {
			const focused = document.activeElement;
			const source = boxes.find(
				(b) => focused != null && (b.source.contains(focused) || focused.contains(b.source)),
			);
			if (source) {
				this.active = (
					focused instanceof HTMLElement && focused.contains(source.source)
						? focused
						: source.source
				) as HTMLElement;
			}
		}
		this.pollStatus();
		this.render();
	}

	/** Clear the badge and panel for good (see LintFramework.stop). */
	public stop() {
		this.hidden = true;
		this.active = null;
		this.render();
		this.renderBox.element.remove();
	}

	/** Draft§erve was updated and this copy can't reach it any more
	 * (markdown/archive/16-retest-swap-cloud-services-plan.md): the Fld badge greys and the Issues List only
	 * says to reload the page. A newer copy put into the page removes this one (stop). */
	public markOutdated() {
		if (this.outdated) return;
		this.outdated = true;
		this.boxes = [];
		// Clicking or typing in a field it used to check shows the bar under the field
		// (markdown/archive/24-page-swap-retest-plan.md, item 5).
		const onUse = (e: Event) => {
			if (this.hidden) return;
			if (this.showOutdatedBar(e.target as Node | null)) this.render();
		};
		document.addEventListener('pointerdown', onUse, true);
		document.addEventListener('input', onUse, true);
		this.render();
	}

	/** The field `t` is in, if Draft§erve checked it: it becomes the active field, with the bar. */
	private showOutdatedBar(t: Node | null): boolean {
		const field = this.editableField(t);
		if (!field || this.actions.isChecked?.(field) === false) return false;
		this.active = field;
		this.outdatedBar = true;
		return true;
	}

	/** The outermost editable element around `t` (matches the lint target), or null. */
	private editableField(t: Node | null): HTMLElement | null {
		if (!t || t === this.renderBox.element) return null;
		const el = t instanceof HTMLElement ? t : t.parentElement;
		if (!el) return null;
		const editable =
			el instanceof HTMLTextAreaElement ||
			(el instanceof HTMLInputElement && el.type === 'text') ||
			el.isContentEditable;
		if (!editable) return null;
		let field: HTMLElement = el;
		while (field.parentElement?.isContentEditable) field = field.parentElement;
		return field;
	}

	/** The warnings or reminders changed: draw them. */
	public refresh() {
		this.render();
	}

	/** The site on/off setting changed; read it again and show or hide the badge. */
	public recheckEnabled() {
		this.checkEnabled();
	}

	public openPanel(source: HTMLElement) {
		// The card passes the paragraph it belongs to; keep the whole editor as the field.
		if (!this.active?.contains(source)) this.active = source;
		this.panelOpen = true;
		this.tab = 'all';
		this.render();
	}

	private onFocus(t: Node | null) {
		// Focus inside our own shadow DOM (badge/panel buttons) must not change the active field.
		const field = this.editableField(t);
		if (!field) return;
		if (this.outdated) {
			if (this.showOutdatedBar(field)) this.render();
			return;
		}
		if (field !== this.active) {
			this.active = field;
			this.panelOpen = false;
			this.checkEnabled();
			this.render();
		}
	}

	/** Hide the badge and panel now; the saved setting follows. */
	private turnOffHere() {
		this.enabledChecks++; // an answer already on its way is out of date
		this.enabledHere = false;
		this.panelOpen = false;
		this.render();
	}

	/** Only the newest on/off answer counts (an older one can arrive last). */
	private enabledChecks = 0;
	/** An answer is on its way (the status poll doesn't ask again meanwhile). */
	private enabledPending = false;

	private checkEnabled() {
		// Out of date: the extension can't be asked; the last answer stands.
		if (this.outdated) return;
		const mine = ++this.enabledChecks;
		this.enabledPending = true;
		this.actions.isEnabledHere?.().then((enabled) => {
			if (mine !== this.enabledChecks) return;
			this.enabledPending = false;
			this.enabledHere = enabled;
			this.render();
		}).catch(() => {
			// Ask again on the next status poll.
			if (mine === this.enabledChecks) this.enabledPending = false;
		});
	}

	private pollStatus() {
		if (this.outdated) return;
		if (!this.actions.getAiStatus || Date.now() - this.statusAt < STATUS_POLL_MS) return;
		this.statusAt = Date.now();
		this.actions
			.getAiStatus()
			.then((s) => {
				const changed = JSON.stringify(s) !== JSON.stringify(this.aiStatus);
				this.aiStatus = s;
				if (changed) this.render();
			})
			.catch(() => {});
		if (this.enabledHere === null && !this.enabledPending) this.checkEnabled();
	}

	/** Unique issues for the active field, in text order. */
	private issues(): Issue[] {
		const seen = new Set<PageLint>();
		const out: Issue[] = [];
		for (const box of this.boxes) {
			// Rich editors are linted one paragraph at a time, so a box's source can be
			// a paragraph inside the active editor.
			if (!this.active?.contains(box.source) || seen.has(box.lint)) continue;
			seen.add(box.lint);
			out.push({ lint: box.lint, box });
		}
		return out.sort((a, b) => a.lint.span.start - b.lint.span.start);
	}

	private render() {
		const host = this.renderBox.element;
		const field = this.active;
		const show =
			!this.hidden &&
			// Not until the site is known to be on (it may be off; the answer can take a moment).
			this.enabledHere === true &&
			field != null &&
			field.isConnected &&
			// A field Draft§erve doesn't check gets no badge (a green check there would say it's fine).
			this.actions.isChecked?.(field) !== false &&
			isVisible(field);

		if (!show) {
			this.renderBox.render(h('div', {}, []));
			if (host.isConnected && host.matches(':popover-open')) host.hidePopover();
			return;
		}

		const issues = this.issues();
		const rect = field.getBoundingClientRect();
		const children: (VNode | undefined)[] = [
			styleTag(),
			this.badge(rect, issues),
			this.panelOpen ? this.panel(rect, issues) : undefined,
			this.outdated && this.outdatedBar ? this.outdatedBarNode(rect) : undefined,
		];
		this.renderBox.render(h('div', {}, children.filter((c): c is VNode => c != null)));
		if (host.isConnected && !host.matches(':popover-open')) host.showPopover();
		this.raiseAboveModalDialog(host);
	}

	/** The badge is inside an open modal dialog (see `topLayerParent`), but opening the dialog
	 * moves the focus into it, which can draw the badge just before the dialog takes the top of
	 * the browser's top layer: the badge is then hidden under the dialog's box. Showing it again
	 * puts it back on top. */
	private raiseAboveModalDialog(host: HTMLElement) {
		if (!host.matches(':popover-open')) return;
		const badge = host.shadowRoot?.querySelector('.ds-badge-main');
		if (!badge) return;
		const r = badge.getBoundingClientRect();
		const x = r.left + r.width / 2;
		const y = r.top + r.height / 2;
		if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return;
		const on = document.elementFromPoint(x, y);
		if (!on || on === host) return;
		const dialog = on.closest('dialog');
		if (!dialog?.matches(':modal')) return;
		host.hidePopover();
		host.showPopover();
	}

	/** Under the field, kept on screen: this copy is out of date and isn't checking. */
	private outdatedBarNode(rect: DOMRect): VNode {
		const width = clamp(rect.width, 260, window.innerWidth - 8);
		const left = clamp(rect.left, 4, window.innerWidth - width - 4);
		const top = clamp(rect.bottom + 4, 4, window.innerHeight - 48);
		return h(
			'div',
			{ className: 'ds-outdated-bar', role: 'status', style: { left: `${left}px`, top: `${top}px`, width: `${width}px` } },
			OUTDATED_TEXT,
		);
	}

	// ---------- badge ----------

	private badgeState(count: number): { cls: string; html: string; title: string } {
		if (this.outdated) return { cls: 'ds-offline', html: '!', title: OUTDATED_TEXT };
		const state = this.badgeStateWithoutNotices(count);
		const notices = this.notices();
		if (notices.length > 0) state.title = `${notices.map((n) => `● ${n.text}`).join('\n')}\n${state.title}`;
		return state;
	}

	private notices(): Notice[] {
		// Out of date: its notices (an update offer among them) are stale.
		if (this.outdated) return [];
		return this.actions.getNotices?.() ?? [];
	}

	private badgeStateWithoutNotices(count: number): { cls: string; html: string; title: string } {
		const s = this.aiStatus;
		// No checker: a green check would say the text is fine when nothing was checked.
		if (s?.checkerMessage) return { cls: 'ds-offline', html: '!', title: s.checkerMessage };
		// No grammar checker right now: the AI's state doesn't apply.
		if (s && s.contextChecker === null) {
			return count > 0
				? { cls: 'ds-count', html: String(count), title: `${count} issue${count === 1 ? '' : 's'}.` }
				: { cls: 'ds-clean', html: ICONS.check, title: 'No issues found.' };
		}
		const aiNote = s?.message
			? ` ${s.message}`
			: s?.state === 'unauthorized' || s?.state === 'no-token'
				? ' AI configuration settings are incomplete or incorrect.'
				: '';
		if (count > 0) {
			return {
				cls: 'ds-count',
				html: String(count),
				title: `${count} issue${count === 1 ? '' : 's'}.${aiNote}`,
			};
		}
		if (s && s.pending > 0) return { cls: 'ds-busy', html: '<i></i><i></i><i></i>', title: 'Checking…' };
		// The user's choice (2026-10-21): the "!" is only for a checker that isn't working. With
		// the AI paused or not set up, spelling still found nothing: a check, and the AI's
		// state in the hover text (the popup explains it too).
		if (s && s.state !== 'ok' && s.state !== 'off') {
			return { cls: 'ds-clean', html: ICONS.check, title: `No spelling issues.${aiNote}` };
		}
		return { cls: 'ds-clean', html: ICONS.check, title: `No issues found.${aiNote}` };
	}

	private badge(rect: DOMRect, issues: Issue[]): VNode {
		const state = this.badgeState(issues.length);
		// Usual place: the field's bottom-right corner, moved by the user's drag, kept on screen.
		const right = clamp(window.innerWidth - rect.right + 8 - this.badgeOffset.dx, 4, window.innerWidth - 30);
		const bottom = clamp(window.innerHeight - rect.bottom + 8 - this.badgeOffset.dy, 4, window.innerHeight - 26);

		const open = () => {
			if (this.justDragged) return;
			this.panelOpen = !this.panelOpen;
			this.tab = 'all';
			this.render();
		};

		const main = h(
			'button',
			{
				className: `ds-badge-main ${state.cls}`,
				type: 'button',
				title: this.hover ? '' : `Fld badge\n${state.title}`,
				onclick: open,
				onmousedown: (e: Event) => e.preventDefault(),
				onpointerdown: (e: PointerEvent) => this.startBadgeDrag(e),
				html: state.html,
			},
			[],
		);

		const pillButtons = this.hover
			? [
					this.actions.disableOnSite && !this.outdated
						? h('button', {
								className: 'ds-pill-btn',
								type: 'button',
								title: 'Turn off Draft§erve for this site',
								html: ICONS.power,
								onmousedown: (e: Event) => e.preventDefault(),
								onclick: () => {
									this.turnOffHere();
									this.actions.disableOnSite!();
								},
							}, [])
						: undefined,
					h('button', {
						className: 'ds-pill-btn ds-pill-logo',
						type: 'button',
						title: 'Open the issue list',
						html: ICONS.logo,
						onmousedown: (e: Event) => e.preventDefault(),
						onclick: open,
					}, []),
				].filter((n): n is VNode => n != null)
			: [];

		return h(
			'div',
			{
				className: `ds-badge ${this.hover ? 'ds-pill' : ''} ${this.aiStatus?.logging || this.notices().length > 0 ? 'ds-logging' : ''}`,
				style: { right: `${right}px`, bottom: `${bottom}px` },
				onmouseenter: () => {
					this.hover = true;
					this.render();
				},
				onmouseleave: () => {
					this.hover = false;
					this.render();
				},
			},
			[
				this.hover && !this.panelOpen && !this.draggingBadge
					? h('div', { className: 'ds-tip' }, 'Click to open · drag to move')
					: undefined,
				...pillButtons,
				main,
			].filter((n): n is VNode => n != null),
		);
	}

	// ---------- panel ----------

	private panel(rect: DOMRect, issues: Issue[]): VNode {
		const counts = new Map<CategoryId, number>();
		let suggestionCount = 0;
		for (const i of issues) {
			if (severityOf(i.lint) === 'suggestion') {
				suggestionCount++;
				continue;
			}
			const c = categoryOf(i.lint.lint_kind).id;
			counts.set(c, (counts.get(c) ?? 0) + 1);
		}
		if (this.tab === 'suggestions' ? suggestionCount === 0 : this.tab !== 'all' && !counts.has(this.tab)) {
			this.tab = 'all';
		}
		const shown =
			this.tab === 'all'
				? issues
				: this.tab === 'suggestions'
					? issues.filter((i) => severityOf(i.lint) === 'suggestion')
					: issues.filter(
							(i) => severityOf(i.lint) === 'error' && categoryOf(i.lint.lint_kind).id === this.tab,
						);

		// Where the user last dragged it; otherwise beside the field if there's room on the
		// right, or inside the field's right edge.
		let left: number;
		let top: number;
		const width = this.panelWidth();
		const height = this.panelPos?.height;
		if (this.panelPos) {
			({ left, top } = clampPanel(this.panelPos));
		} else {
			left = rect.right + 12;
			if (left + width > window.innerWidth - 8) {
				left = Math.max(8, Math.min(rect.right, window.innerWidth) - width - 8);
			}
			top = Math.min(Math.max(8, rect.top), Math.max(8, window.innerHeight - 520));
		}
		this.drawnPos = { left, top, width, height: height ?? 0 };

		const tab = (id: Tab, label: string, n: number) =>
			h(
				'button',
				{
					className: `ds-tab ${this.tab === id ? 'ds-tab-on' : ''}`,
					type: 'button',
					onclick: () => {
						this.tab = id;
						this.render();
					},
				},
				[label, h('span', { className: 'ds-tab-n' }, String(n))],
			);

		const tabs = [
			tab('all', 'All', issues.length),
			...CATEGORY_ORDER.filter((c) => counts.has(c)).map((c) =>
				tab(c, CATEGORIES[c].label, counts.get(c)!),
			),
			...(suggestionCount > 0 ? [tab('suggestions', 'Suggestions', suggestionCount)] : []),
		];

		const acceptable = shown.filter((i) => i.lint.suggestions.length > 0);
		const summaryLabel =
			this.tab === 'all' || this.tab === 'suggestions'
				? ''
				: `${CATEGORIES[this.tab].label.toLowerCase()} `;
		const summary = h('div', { className: 'ds-summary' }, kids(
			h('span', {}, [
				h('b', { className: 'ds-summary-n' }, `${shown.length} ${summaryLabel}`),
				// "Suggestion" means optional here, so only the Suggestions tab counts suggestions.
				this.tab === 'suggestions'
					? shown.length === 1 ? 'suggestion' : 'suggestions'
					: shown.length === 1 ? 'issue' : 'issues',
			]),
			acceptable.length > 0
				? h(
						'button',
						{
							className: 'ds-accept-all',
							type: 'button',
							onclick: () => this.acceptAll(acceptable),
						},
						[h('span', { className: 'ds-ico', html: ICONS.check }, []), 'Accept all'],
					)
				: undefined,
		));

		const body =
			shown.length === 0 && this.aiStatus?.checkerMessage
				? h('div', { className: 'ds-empty' }, [this.aiStatus.checkerMessage])
				: shown.length === 0
				? h('div', { className: 'ds-empty' }, [
						h('span', { className: 'ds-ico ds-big', html: ICONS.check }, []),
						'No issues found.',
					])
				: h(
						'div',
						{ className: 'ds-list' },
						shown.map((i) => this.issueCard(i)),
					);

		return h(
			'div',
			{
				className: 'ds-panel',
				style: {
					left: `${left}px`,
					top: `${top}px`,
					width: `${width}px`,
					...(height
						? { height: `${Math.min(height, window.innerHeight - top - 8)}px`, maxHeight: 'none' }
						: {}),
				},
			},
			kids(
				h(
					'div',
					{
						className: 'ds-grip',
						title: 'Drag to move',
						onpointerdown: (e: PointerEvent) => this.startDrag(e),
					},
					[h('span', {}, [])],
				),
				h('div', {
					className: 'ds-panel-head',
					title: 'Drag to move',
					onpointerdown: (e: PointerEvent) => this.startDrag(e),
				}, [
					h('span', { className: 'ds-logo', html: ICONS.logo }, []),
					h('span', { className: 'ds-panel-title' }, [
						'Draft§erve',
						h('span', { className: 'ds-by' }, ' · Issues List'),
					]),
					h('button', {
						className: 'ds-x',
						type: 'button',
						title: 'Close',
						html: ICONS.close,
						onclick: () => {
							this.panelOpen = false;
							this.render();
						},
					}, []),
				]),
				this.outdated ? undefined : h('div', { className: 'ds-tabs' }, tabs),
				shown.length > 0 && !this.outdated ? summary : undefined,
				this.outdated
					? h('div', { className: 'ds-empty' }, OUTDATED_TEXT)
					: body,
				...this.notices().map((n) =>
					h('div', { className: `ds-notice ${n.buttonsBelow ? 'ds-notice-stacked' : ''}`, key: `notice-${n.id}` }, [
						h('span', {}, `● ${n.text}`),
						...n.buttons.map((b) =>
							h(
								'button',
								{
									className: 'ds-notice-btn',
									key: b.id,
									type: 'button',
									onclick: () => {
										if (b.turnsOff) this.turnOffHere();
										this.actions.runNotice?.(n.id, b.id);
									},
								},
								b.label,
							),
						),
					]),
				),
				this.aiStatus?.logging && !this.outdated
					? h(
							'button',
							{
								className: 'ds-log-warn',
								type: 'button',
								title: 'Open the check log setting',
								onclick: () => this.actions.openOptions?.('check-log'),
							},
							[
								h('span', {}, '● Check log is ON: sentences are saved in this browser. '),
								h('u', {}, 'Turn it off in Settings'),
							],
						)
					: undefined,
				this.outdated ? undefined : h('div', { className: 'ds-panel-foot' }, this.statusLine()),
				h(
					'div',
					{
						className: 'ds-resize',
						title: 'Drag to resize',
						onpointerdown: (e: PointerEvent) => this.startResize(e),
					},
					[],
				),
			),
		);
	}

	/** Drag the panel by its header; the final position is saved for next time. */
	/** Drag the badge out of the way of the text. A press that doesn't move is a normal click. */
	private startBadgeDrag(e: PointerEvent) {
		if (e.button !== 0) return;
		const x0 = e.clientX;
		const y0 = e.clientY;
		const start = { ...this.badgeOffset };
		let moved = false;
		const move = (ev: PointerEvent) => {
			const dx = ev.clientX - x0;
			const dy = ev.clientY - y0;
			if (!moved && Math.hypot(dx, dy) < 4) return;
			moved = true;
			this.draggingBadge = true;
			this.badgeOffset = { dx: start.dx + dx, dy: start.dy + dy };
			this.render();
		};
		const up = () => {
			window.removeEventListener('pointermove', move, true);
			window.removeEventListener('pointerup', up, true);
			this.draggingBadge = false;
			if (!moved) return;
			this.justDragged = true;
			setTimeout(() => {
				this.justDragged = false;
			}, 0);
			this.actions.setBadgeOffset?.(this.badgeOffset);
			this.render();
		};
		window.addEventListener('pointermove', move, true);
		window.addEventListener('pointerup', up, true);
	}

	private startDrag(e: PointerEvent) {
		if (e.button !== 0 || (e.target as Element | null)?.closest?.('button')) return;
		e.preventDefault();
		const dx = e.clientX - this.drawnPos.left;
		const dy = e.clientY - this.drawnPos.top;
		const move = (ev: PointerEvent) => {
			this.panelPos = clampPanel({
				...this.panelPos,
				left: ev.clientX - dx,
				top: ev.clientY - dy,
			});
			this.render();
		};
		const up = () => {
			window.removeEventListener('pointermove', move, true);
			window.removeEventListener('pointerup', up, true);
			if (this.panelPos) this.actions.setPanelPosition?.(this.panelPos);
		};
		window.addEventListener('pointermove', move, true);
		window.addEventListener('pointerup', up, true);
	}

	private panelWidth(): number {
		const w = this.panelPos?.width ?? PANEL_WIDTH;
		return Math.min(Math.max(PANEL_MIN_WIDTH, w), window.innerWidth - 16);
	}

	/** Resize from the bottom-right corner; the size is saved with the position. */
	private startResize(e: PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		const start = { ...this.drawnPos };
		if (!start.height) {
			const panel = (e.currentTarget as HTMLElement | null)?.parentElement;
			start.height = panel?.getBoundingClientRect().height ?? 520;
		}
		const x0 = e.clientX;
		const y0 = e.clientY;
		const move = (ev: PointerEvent) => {
			this.panelPos = {
				left: start.left,
				top: start.top,
				width: Math.min(
					Math.max(PANEL_MIN_WIDTH, start.width + ev.clientX - x0),
					window.innerWidth - start.left - 8,
				),
				height: Math.min(
					Math.max(PANEL_MIN_HEIGHT, start.height + ev.clientY - y0),
					window.innerHeight - start.top - 8,
				),
			};
			this.render();
		};
		const up = () => {
			window.removeEventListener('pointermove', move, true);
			window.removeEventListener('pointerup', up, true);
			if (this.panelPos) this.actions.setPanelPosition?.(this.panelPos);
		};
		window.addEventListener('pointermove', move, true);
		window.addEventListener('pointerup', up, true);
	}

	private issueCard(issue: Issue): VNode {
		const { lint, box } = issue;
		const category = categoryOf(lint.lint_kind);
		const sug = lint.suggestions[0];
		const replacement =
			sug == null
				? null
				: sug.kind === SuggestionKind.Remove
					? ''
					: sug.kind === SuggestionKind.InsertAfter
						? lint.problem_text + sug.replacement_text
						: sug.replacement_text;

		return h('div', { className: 'ds-issue' }, [
			h('div', { className: 'ds-issue-top' }, kids(
				h('span', { className: 'ds-dot', style: { background: category.color } }, []),
				h('span', {}, category.action),
				severityOf(lint) === 'suggestion'
					? h('span', { className: 'ds-tag ds-tag-sugg' }, 'Suggestion')
					: undefined,
				// The checker's short name, with the AI model in its tooltip (markdown/archive/49-tips-panel-label-plan.md).
				h('span', { className: 'ds-tag', title: findingTagTitle(box.rule, box.lint.checker) }, shortFindingTag(box.rule, box.lint.checker)),
			)),
			replacement == null
				? h('div', { className: 'ds-issue-msg', html: lint.message_html }, [])
				: h('div', { className: 'ds-change' }, [
						h('span', {}, lint.problem_text),
						h('span', { className: 'ds-arrow' }, '→'),
						h('span', { className: 'ds-new' }, replacement === '' ? '(remove)' : replacement),
					]),
			h('div', { className: 'ds-preview' }, preview(lint, replacement)),
			this.flagFormFor === lint.context_hash && this.actions.flagFinding
				? flagForm(
						(note) => this.flag(issue, note),
						() => {
							this.flagFormFor = null;
							this.render();
						},
						this.actions.openOptions ? () => void this.actions.openOptions!('flagged') : undefined,
					)
				: h('div', { className: 'ds-issue-actions' }, kids(
				sug
					? h(
							'button',
							{
								className: 'ds-accept',
								type: 'button',
								onclick: () => Promise.resolve(box.applySuggestion(sug)),
							},
							'Accept',
						)
					: undefined,
				box.ignoreLint
					? h(
							'button',
							{ className: 'ds-ignore', type: 'button', onclick: () => box.ignoreLint!() },
							'Ignore',
						)
					: undefined,
				this.actions.lookUp
					? h(
							'button',
							{
								className: 'ds-ref',
								type: 'button',
								title: 'Search the web for the rule behind this (opens a new tab)',
								onclick: () => this.actions.lookUp!(lookupQueryForLint(lint, isAiRule(box.rule))),
							},
							'See rule reference',
						)
					: undefined,
				this.actions.flagFinding
					? h(
							'button',
							{
								className: 'ds-flagit',
								type: 'button',
								title: 'Save this finding for review: it is wrong (Settings → Flagged findings)',
								onclick: () => {
									this.flagFormFor = lint.context_hash;
									this.render();
								},
							},
							'Flag for review',
						)
					: undefined,
			)),
		]);
	}

	/**
	 * @brief Flag it, in an issue's "Flag for review" form (step B2): saves the flag, then hides the finding as
	 * Ignore does, with no suggestion record (decision 4). A failure is logged, and the form closes either way.
	 * @param issue The issue.
	 * @param note Why the writer disagrees; may be empty.
	 */
	private flag(issue: Issue, note: string): void {
		const { lint, box } = issue;
		try {
			this.actions
				.flagFinding!(flagReportFor(lint, box.rule, note))
				.then(() => (box.ignoreLint ? box.ignoreLint({ record: false }) : undefined))
				.catch((e) => console.error("Draft§erve couldn't save the flag:", e))
				.finally(() => {
					this.flagFormFor = null;
					this.render();
				});
		} catch (e) {
			console.error("Draft§erve couldn't save the flag:", e);
			this.flagFormFor = null;
			this.render();
		}
	}

	/** Apply the first suggestion of each issue, last in the text first so earlier offsets stay valid. */
	private acceptAll(issues: Issue[]) {
		const ordered = [...issues].sort((a, b) => b.lint.span.start - a.lint.span.start);
		for (const { lint, box } of ordered) {
			box.applySuggestion(lint.suggestions[0]);
		}
	}

	private statusLine(): VNode[] {
		const s = this.aiStatus;
		let text: string;
		if (s?.contextChecker === null) text = 'Spelling only (grammar isn\'t checked right now)';
		else if (s == null || s.state === 'off') text = 'Spelling only (AI is off)';
		else if (s.message) text = s.message;
		else if (s.state === 'ok') text = s.pending > 0 ? 'The AI is checking…' : 'Spelling + AI';
		else text = 'AI configuration settings are incomplete or incorrect.';
		const section = 'ai';
		const label = 'Settings';
		const settings = this.actions.openOptions
			? h(
					'button',
					{ className: 'ds-link', type: 'button', onclick: () => this.actions.openOptions!(section) },
					label,
				)
			: undefined;
		return [h('span', {}, `${text}${versionSuffix()}`), settings].filter((n): n is VNode => n != null);
	}
}

const OUTDATED_TEXT = "Draft§erve was updated and isn't checking this page. Reload the page or restart your browser.";

/** The extension's runtime, when this runs in the extension (this package doesn't depend on its types). */
declare const chrome: { runtime: { getManifest(): { version: string } } };

/** " · v0.4.0" for the panel footer (the user's request, 2026-10-04); empty outside an extension. */
function versionSuffix(): string {
	try {
		const v = chrome.runtime.getManifest().version;
		return v ? ` · v${v}` : '';
	} catch {
		return '';
	}
}

function clamp(v: number, lo: number, hi: number): number {
	return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

/** Keep a dragged panel on screen (the window may be smaller than when it was saved). */
function clampPanel(pos: PanelPosition): PanelPosition {
	const width = Math.min(Math.max(PANEL_MIN_WIDTH, pos.width ?? PANEL_WIDTH), window.innerWidth - 16);
	return {
		...pos,
		left: Math.min(Math.max(8, pos.left), Math.max(8, window.innerWidth - width - 8)),
		top: Math.min(Math.max(8, pos.top), Math.max(8, window.innerHeight - 120)),
	};
}

/** The sentence around the issue, with the original struck through and the fix in green. */
function preview(lint: PageLint, replacement: string | null): VNode[] {
	const text = lint.source;
	const { start, end } = lint.span;
	let s = start;
	while (s > 0 && !/[.!?\n]/.test(text[s - 1])) s--;
	let e = end;
	while (e < text.length && !/[.!?\n]/.test(text[e])) e++;
	if (e < text.length && text[e] !== '\n') e++;

	let before = text.slice(s, start).trimStart();
	let after = text.slice(end, e).trimEnd();
	if (before.length > 60) before = `…${before.slice(-60)}`;
	if (after.length > 60) after = `${after.slice(0, 60)}…`;

	return [
		h('span', {}, before),
		h('s', { className: 'ds-old' }, text.slice(start, end)),
		replacement ? h('span', { className: 'ds-new' }, replacement) : undefined,
		h('span', {}, after),
	].filter((n): n is VNode => n != null);
}

function styleTag(): VNode {
	return h('style', {}, [
		`*{box-sizing:border-box}
    .ds-badge,.ds-panel{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;pointer-events:auto}
    .ds-badge{position:fixed;z-index:4999;display:flex;align-items:center;gap:2px;border-radius:999px}
    .ds-pill{background:#fff;padding:3px;box-shadow:0 2px 10px rgba(0,0,0,.18)}
    .ds-tip{position:absolute;bottom:calc(100% + 8px);right:0;white-space:nowrap;background:#1f2a24;color:#fff;font-size:13px;padding:6px 10px;border-radius:6px}
    .ds-tip:after{content:"";position:absolute;top:100%;right:10px;border:6px solid transparent;border-top-color:#1f2a24}
    .ds-pill-btn{all:unset;cursor:pointer;width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:#3b4148}
    .ds-pill-btn:hover{background:#eef0f2}
    .ds-pill-btn svg,.ds-ico svg,.ds-logo svg,.ds-x svg,.ds-badge-main svg{width:13px;height:13px;fill:currentColor}
    .ds-badge-main{all:unset;cursor:pointer;touch-action:none;min-width:22px;height:22px;padding:0 6px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff;box-shadow:0 1px 4px rgba(0,0,0,.2)}
    .ds-pill .ds-badge-main{border-radius:6px;box-shadow:none}
    .ds-count{background:#d32f2f}
    .ds-clean{background:#2e7d32}
    .ds-offline{background:#9aa1a9}
    .ds-outdated-bar{position:fixed;z-index:4999;box-sizing:border-box;padding:6px 10px;border-radius:6px;background:#fff4d6;color:#5c4400;border:1px solid #e0b84a;font:600 13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.15);pointer-events:auto}
    .ds-busy{background:#fff;min-width:0;width:24px;height:12px;padding:0 4px;gap:3px;box-shadow:0 1px 3px rgba(0,0,0,.2)}
    .ds-busy i{display:block;flex:0 0 auto;width:5px;height:5px;border-radius:50%;background:#dd6b4d;animation:dsDot 1.1s ease-in-out infinite}
    .ds-busy i:nth-child(2){width:4px;height:4px;animation-delay:.15s}
    .ds-busy i:nth-child(3){animation-delay:.3s}
    @keyframes dsDot{0%,60%,100%{transform:translateY(0) scale(1)}30%{transform:translateY(-2px) scale(1.3)}}
    @media (prefers-reduced-motion:reduce){.ds-busy i{animation-duration:2.4s}}
    .ds-panel{position:fixed;z-index:4999;max-height:520px;display:flex;flex-direction:column;background:#fff;color:#1f2328;border-radius:14px;box-shadow:0 10px 36px rgba(0,0,0,.18),0 1px 4px rgba(0,0,0,.08);overflow:hidden}
    .ds-grip{display:flex;justify-content:center;padding-top:6px;cursor:grab}
    .ds-grip span{width:28px;height:4px;border-radius:2px;background:#d0d5da}
    .ds-panel-head{display:flex;align-items:center;gap:10px;padding:4px 16px 8px;cursor:grab;user-select:none}
    .ds-logo{width:30px;height:30px;display:inline-flex}
    .ds-logo svg{width:30px;height:30px}
    .ds-pill-logo svg{width:20px;height:20px}
    .ds-panel-title{font-weight:600;font-size:15px;flex:1}.ds-by{font-weight:400;font-size:12px;color:#6b7280}
    .ds-x{all:unset;cursor:pointer;color:#57606a;width:26px;height:26px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center}
    .ds-x:hover{background:#f3f4f6}
    .ds-tabs{display:flex;flex-wrap:wrap;column-gap:10px;padding:0 12px;border-bottom:1px solid #e6e8eb}
    .ds-tab{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:8px 6px;font-size:14px;color:#3b4148;border-bottom:2px solid transparent;white-space:nowrap}
    .ds-tab-on{color:#1f2328;font-weight:600;border-bottom-color:#2e7d32}
    .ds-tab-n{min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#fde7e7;color:#b3261e;font-size:12px;display:inline-flex;align-items:center;justify-content:center}
    .ds-tab-on .ds-tab-n{background:#1f2328;color:#fff}
    .ds-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 12px 4px;padding:10px 12px;border:1px solid #e6e8eb;border-radius:10px;font-size:14px}
    .ds-summary-n{color:#b3261e}
    .ds-accept-all{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;border:1.5px solid #2e7d32;color:#2e7d32;border-radius:999px;padding:5px 14px;font-weight:600;font-size:14px}
    .ds-accept-all:hover{background:#edf7ee}
    .ds-list{flex:1 1 auto;min-height:0;overflow-y:auto;padding:8px 12px 12px;display:flex;flex-direction:column;gap:10px}
    .ds-issue{border-radius:12px;box-shadow:0 2px 10px rgba(0,0,0,.1);padding:10px 14px 12px;background:#fff}
    .ds-issue-top{display:flex;align-items:center;gap:8px;font-size:13px;color:#5f6b66}
    .ds-issue-top > span:nth-child(2){margin-right:auto}
    .ds-tag-sugg{background:#fff4e0;color:#8a5a12}
    .ds-tag{background:#e9ecef;color:#44524a;border-radius:6px;padding:1px 8px;font-size:12px}
    .ds-dot{width:8px;height:8px;border-radius:50%;flex:0 0 auto}
    .ds-change{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:8px 0 6px;font-size:16px}
    .ds-arrow{color:#8b949e;font-size:13px}
    .ds-change .ds-new{border:1.5px solid #7cc285;background:#edf7ee;border-radius:6px;padding:1px 6px}
    .ds-new{color:#2e7d32;font-weight:700}
    .ds-issue-msg{margin:8px 0 6px;font-size:14px;color:#3b4148}
    .ds-preview{font-size:13px;line-height:19px;color:#3b4148;margin-bottom:10px}
    .ds-old{color:#6e7781}
    .ds-preview .ds-new{margin-left:4px}
    .ds-issue-actions{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px}
    .ds-accept{all:unset;cursor:pointer;background:#2e7d32;color:#fff;font-weight:600;font-size:14px;padding:6px 18px;border-radius:999px}
    .ds-accept:hover{background:#276b2b}
    .ds-ignore{all:unset;cursor:pointer;font-size:14px;font-weight:600;color:#1f2328;padding:6px 4px}
    .ds-ignore:hover{text-decoration:underline}
    .ds-ref{all:unset;cursor:pointer;margin-left:auto;font-size:13px;color:#57606a;padding:6px 4px}
    .ds-ref:hover{text-decoration:underline;color:#1f2328}
    .ds-flagit{all:unset;cursor:pointer;font-size:13px;color:#57606a;padding:6px 4px}
    .ds-flagit:hover{text-decoration:underline;color:#1f2328}
    ${FLAG_FORM_CSS}
    .ds-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:28px 12px;color:#57606a;font-size:14px}
    .ds-big{width:36px;height:36px;border-radius:50%;background:#edf7ee;color:#2e7d32;display:inline-flex;align-items:center;justify-content:center}
    .ds-notice{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:8px 16px;background:#fff4e0;color:#8a5a12;font-size:13px;font-weight:600;border-top:1px solid #f3dcb0}
    .ds-notice span{flex:1 1 auto}
    .ds-notice-stacked{flex-direction:column;align-items:flex-start}
    .ds-notice-btn{border:0;background:none;padding:0;cursor:pointer;font:inherit;color:inherit;text-decoration:underline}
    .ds-log-warn{display:block;width:100%;text-align:left;border:0;cursor:pointer;font-family:inherit;padding:8px 16px;background:#fff4e0;color:#8a5a12;font-size:13px;font-weight:600;border-top:1px solid #f3dcb0}
    .ds-logging::after{content:"";position:absolute;top:-3px;right:-3px;width:10px;height:10px;border-radius:50%;background:#f0a020;border:2px solid #fff}
    .ds-panel-foot{display:flex;justify-content:space-between;align-items:center;padding:10px 16px;background:#edf5ee;color:#2e5c35;font-size:13px}
    .ds-link{all:unset;cursor:pointer;font-weight:600;flex:0 0 auto;margin-left:12px}
    .ds-resize{position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;
      background:linear-gradient(135deg,transparent 50%,#b8c0c8 50%,#b8c0c8 58%,transparent 58%,transparent 70%,#b8c0c8 70%,#b8c0c8 78%,transparent 78%)}
    .ds-link:hover{text-decoration:underline}
    @media (prefers-color-scheme:dark){
      .ds-pill{background:#1c2128}.ds-pill-btn{color:#c9d1d9}.ds-pill-btn:hover{background:#2d333b}
      .ds-panel,.ds-issue{background:#1c2128;color:#e6edf3}
      .ds-tabs{border-bottom-color:#30363d}.ds-tab{color:#9aa4af}.ds-tab-on{color:#e6edf3}
      .ds-tab-on .ds-tab-n{background:#e6edf3;color:#1c2128}
      .ds-summary{border-color:#30363d}.ds-x{color:#9aa4af}.ds-x:hover{background:#2d333b}
      .ds-issue{box-shadow:0 2px 10px rgba(0,0,0,.5)}.ds-issue-msg,.ds-preview,.ds-ignore,.ds-ref,.ds-flagit{color:#c9d1d9}
      .ds-new,.ds-accept-all{color:#6fcf7c}.ds-accept-all{border-color:#6fcf7c}
      .ds-change .ds-new{background:#1d3324;border-color:#2f6b3a}
      .ds-panel-foot{background:#1d3324;color:#b7d9bd}.ds-tag{background:#2d333b;color:#c9d1d9}
    }`,
	]);
}
