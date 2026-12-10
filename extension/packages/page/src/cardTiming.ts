/**
 * @file cardTiming.ts
 * @brief When the suggestion card opens and closes (see the UI rules in .claude/CLAUDE.md;
 * markdown/archive/38-own-code-plan.md).
 *
 * - The card opens when the mouse rests on an underline for HOVER_MS, or on a click on it.
 * - It closes on any click outside it, on a right-click, on Escape, and once the mouse has been off
 *   both the underline and the card for CLOSE_MS (time to cross the gap from the word to the card).
 * - While the Flag for review form is open, only a click outside or Escape closes it, so a
 *   half-written note isn't lost.
 * - When the underlines are redrawn (typing, scrolling, new findings), an open card stays open as
 *   long as its finding is still there.
 */
import { card, type CardActions, isFlagFormOpen } from './card';
import { h, Surface, topLayerParent } from './dom';
import { contains } from './geometry';
import type { Mark } from './marks';

/** @brief How long the mouse must rest on an underline before its card opens, in ms. */
export const HOVER_MS = 300;

/** @brief How long the mouse may be off the underline and the card before the card closes, in ms. */
export const CLOSE_MS = 350;

/**
 * @brief A finding's identity across redraws (marks are rebuilt each time).
 * @param m The mark.
 */
function findingKey(m: Mark): string {
	return `${m.rule}|${m.lint.span.start}|${m.lint.span.end}|${m.lint.message_html}`;
}

export class CardTiming {
	private marks: Mark[] = [];
	/** The finding whose card is open, or null. */
	private openKey: string | null = null;
	/** The last mouse position. */
	private pointer: { x: number; y: number } | null = null;
	/** The finding under the mouse whose hover timer runs. */
	private hoverKey: string | null = null;
	private hoverTimer: number | null = null;
	private closeTimer: number | null = null;
	private readonly surface: Surface;
	/** The listener put on each field with underlines, so a click on one opens its card. */
	private readonly onFieldPointerDown = (e: Event) => this.fieldPointerDown(e as PointerEvent);
	/** The fields that have that listener now. */
	private listened = new Set<EventTarget>();

	/** @param actions What the card's buttons do. */
	constructor(private readonly actions: CardActions) {
		this.surface = new Surface(topLayerParent);
		const host = this.surface.element;
		host.popover = 'manual';
		host.style.pointerEvents = 'none';
		host.style.border = 'none';
		document.addEventListener('pointermove', (e) => this.pointerMove(e), { capture: true, passive: true });
		document.addEventListener('pointerdown', (e) => this.pagePointerDown(e), true);
	}

	/**
	 * @brief Whether the writer is busy with a finding: a card is open, or the mouse is on an
	 * underline. No new check starts while this is true (markdown/archive/50-editing-pause-plan.md).
	 * @return True while busy.
	 */
	isBusy(): boolean {
		try {
			if (this.openKey != null) return true;
			return this.pointer != null && this.markAt(this.pointer.x, this.pointer.y) != null;
		} catch (e) {
			console.error("Draft§erve couldn't tell whether a card is in use:", e);
			return false;
		}
	}

	/** @brief The open card's mark, if its finding is still underlined. */
	private openMark(): Mark | undefined {
		return this.openKey == null ? undefined : this.marks.find((m) => findingKey(m) === this.openKey);
	}

	/** @brief The mark under a point, if any. */
	private markAt(x: number, y: number): Mark | undefined {
		return this.marks.find((m) => contains(m, x, y));
	}

	/** @brief Whether an event happened in the card. */
	private inCard(e: Event): boolean {
		return e.composedPath().includes(this.surface.element);
	}

	/** @brief Opens the card for a finding, or closes it (null). */
	private show(key: string | null): void {
		this.openKey = key;
		this.render();
	}

	/**
	 * @brief Mouse moves: start the hover timer on an underline, and the close timer once the mouse
	 * has left the open card's underline and the card. The hover timer checks what's under the
	 * mouse when it fires, so redraws in between don't cancel it.
	 */
	private pointerMove(e: PointerEvent): void {
		try {
			if (e.pointerType === 'touch') return;
			this.pointer = { x: e.clientX, y: e.clientY };
			this.watchClose(e);
			const under = this.markAt(e.clientX, e.clientY);
			const key = under ? findingKey(under) : null;
			if (key === this.hoverKey) return;
			this.hoverKey = key;
			if (this.hoverTimer != null) window.clearTimeout(this.hoverTimer);
			this.hoverTimer = null;
			if (key == null) return;
			this.hoverTimer = window.setTimeout(() => {
				this.hoverTimer = null;
				const now = this.pointer ? this.markAt(this.pointer.x, this.pointer.y) : undefined;
				if (!now || findingKey(now) !== key) return;
				if (this.openKey === key || (this.openKey != null && isFlagFormOpen())) return;
				this.stopClose();
				this.show(key);
			}, HOVER_MS);
		} catch (err) {
			console.error('Draft§erve: hover handling failed:', err);
		}
	}

	/** @brief Starts or stops the close timer, from where the mouse is. */
	private watchClose(e: PointerEvent): void {
		if (this.openKey == null || isFlagFormOpen()) return;
		const overUnderline = this.marks.some((m) => findingKey(m) === this.openKey && contains(m, e.clientX, e.clientY));
		if (overUnderline || this.inCard(e)) {
			this.stopClose();
			return;
		}
		if (this.closeTimer != null) return;
		this.closeTimer = window.setTimeout(() => {
			this.closeTimer = null;
			this.show(null);
		}, CLOSE_MS);
	}

	/** @brief Stops the close timer. */
	private stopClose(): void {
		if (this.closeTimer != null) window.clearTimeout(this.closeTimer);
		this.closeTimer = null;
	}

	/**
	 * @brief Any click on the page while a card is open: a click outside the card and its
	 * underlines closes it (a click on an underline is the field's listener's to handle), and so
	 * does a right-click anywhere outside the card.
	 */
	private pagePointerDown(e: PointerEvent): void {
		if (this.openKey == null || this.inCard(e)) return;
		if (e.button === 0 && this.markAt(e.clientX, e.clientY)) return;
		this.show(null);
	}

	/**
	 * @brief A click in a field with underlines: a left click on an underline opens its card,
	 * anywhere else closes the card. Only the left button opens one; a right-click shows just the
	 * browser's menu.
	 */
	private fieldPointerDown(e: PointerEvent): void {
		if (e.button !== 0) {
			if (this.openKey != null) this.show(null);
			return;
		}
		const under = this.markAt(e.clientX, e.clientY);
		this.stopClose();
		this.show(under ? findingKey(under) : null);
	}

	/** @brief Draws the open card, or nothing, and shows or hides its layer. */
	private render(): void {
		const host = this.surface.element;
		const open = this.openMark();
		if (!open) this.openKey = null;
		this.surface.render(
			open
				? card(open, this.actions, () => this.show(null), () => this.render())
				: h('div'),
		);
		try {
			host.style.setProperty('visibility', open ? 'visible' : 'hidden', 'important');
			if (!host.isConnected) return;
			const shown = host.matches(':popover-open');
			if (open && !shown) host.showPopover();
			else if (!open && shown) host.hidePopover();
		} catch (e) {
			console.error("Draft§erve couldn't show or hide the card:", e);
		}
	}

	/**
	 * @brief The underlines were redrawn: these are the marks now.
	 * @param marks The marks on screen.
	 */
	update(marks: Mark[]): void {
		const fields = new Set<EventTarget>(marks.map((m) => m.source));
		for (const f of this.listened) if (!fields.has(f)) f.removeEventListener('pointerdown', this.onFieldPointerDown);
		for (const f of fields) if (!this.listened.has(f)) f.addEventListener('pointerdown', this.onFieldPointerDown);
		this.listened = fields;
		this.marks = marks;
		this.render();
	}
}
