/**
 * @file icons.ts
 * @brief Draft§erve's own small line icons for the card and the badge (markdown/archive/38-own-code-plan.md).
 * Each is a 16 × 16 SVG drawn in the current text color, so the card's and the panel's styles
 * color them.
 */

/**
 * @brief An SVG icon from its drawing.
 * @param body The SVG elements, on a 16 × 16 grid.
 * @return The SVG markup.
 */
function icon(body: string): string {
	return (
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="none" style="fill:none" ' +
		'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
		body +
		'</svg>'
	);
}

/** @brief The icons, as SVG markup. */
export const ICONS = {
	/** Turn off on this site: a circle open at the top, with a line down into it. */
	power: icon('<path d="M5 3.8a5.5 5.5 0 1 0 6 0"/><path d="M8 1.5v6"/>'),
	/** Done / Accept: a check mark. */
	check: icon('<path d="M3 8.5l3.2 3.2L13 4.8"/>'),
	/** Close: a cross. */
	close: icon('<path d="M4 4l8 8M12 4l-8 8"/>'),
	/** Ignore: a waste basket. */
	trash: icon('<path d="M2.5 4.5h11"/><path d="M6 4.5V2.8h4v1.7"/><path d="M4 4.5l.8 9h6.4l.8-9"/>'),
	/** Add to dictionary: an open book. */
	book: icon('<path d="M8 4c-1.6-1.2-3.6-1.5-6-1.2v10c2.4-.3 4.4 0 6 1.2 1.6-1.2 3.6-1.5 6-1.2v-10C11.6 2.5 9.6 2.8 8 4z"/><path d="M8 4v10"/>'),
	/** See all issues: three lines with dots. */
	list: icon('<circle cx="3" cy="4" r=".6"/><circle cx="3" cy="8" r=".6"/><circle cx="3" cy="12" r=".6"/><path d="M6 4h8M6 8h8M6 12h8"/>'),
	/** See rule reference: a magnifying glass. */
	search: icon('<circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4L14 14"/>'),
	/** Flag for review: a flag on a pole. */
	flag: icon('<path d="M3.5 14.5V2"/><path d="M3.5 2.5h9l-2 3 2 3h-9"/>'),
} as const;
