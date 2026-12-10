/**
 * @file section.ts
 * @brief What every Settings section is (markdown/archive/38-own-code-plan.md): something that draws itself
 * and, once the page is up, reads its values and keeps them current.
 */
import type { VNode } from 'draftserve-page';

export interface Section {
	/** @brief What the section looks like now (null: not shown). */
	view(): VNode | null;
	/**
	 * @brief Reads the section's values and starts listening for changes.
	 * @param redraw Redraws the page; called whenever the section's values change.
	 */
	start(redraw: () => void): void;
}
