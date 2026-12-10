/**
 * Draft§erve: other spelling and grammar checkers that may be checking the same page.
 *
 * Browsers don't tell an extension which other extensions are installed (not without asking the
 * user for one more permission), and only the ones working on this page matter. So each checker is
 * found by the elements and attributes it adds to the fields it checks. Every selector was found in
 * that add-on's own code (Firefox versions, 2026-10-03). Grammarly's, LanguageTool's and
 * ProWritingAid's are the same in their Chrome versions; QuillBot's come from running it in Chromium.
 */

export type KnownChecker = {
	id: string;
	name: string;
	selector: string;
	/** Another checker's markers this one adds too: that checker counts only if `unless` is also found. */
	covers?: { id: string; unless: string };
};

export const KNOWN_CHECKERS: KnownChecker[] = [
	// QuillBot checks with LanguageTool's engine and adds LanguageTool's lt-div elements as well
	// (seen running its Chrome version, 2026-10-04).
	{
		id: 'quillbot',
		name: 'QuillBot',
		selector: '[data-qb-tmp-id], qb-toolbar, qb-div[data-qb-element]',
		covers: { id: 'languagetool', unless: '[data-lt-tweaks]' },
	},
	{ id: 'grammarly', name: 'Grammarly', selector: 'grammarly-extension, grammarly-highlight-host' },
	{ id: 'languagetool', name: 'LanguageTool', selector: '[data-lt-tweaks], lt-div' },
	{ id: 'prowritingaid', name: 'ProWritingAid', selector: 'pwa-sync, pwa-root-extension-component' },
	{ id: 'linguix', name: 'Linguix', selector: '[data-linguix-checker-field], html[lx-checker-enabled]' },
	// The checker Draft§erve's first versions were built from; its name and element must match exactly.
	// (Draft§erve's own overlay is draftserve-render-box, so it isn't mistaken for it.)
	{ id: 'harper', name: 'Harper', selector: 'harper-render-box' },
];

/** Storage keys. */
export const CONFLICT_IGNORED_KEY = 'conflictIgnored';
/** True once the user chose "Do not show this notice again" on the browser-spellcheck notice. */
export const SPELLCHECK_NOTICE_OFF_KEY = 'spellcheckNoticeOff';
/** Per site: the checker(s) Draft§erve was paused for there. */
export const conflictPauseKey = (host: string) => `conflictPause ${host}`;

/**
 * @brief The known checkers working in `root`.
 * @param root The page (or part of it) to look in.
 * @param known The checkers to look for.
 * @param host The page's host name. On QuillBot's own site, its editor uses LanguageTool's `lt-div`
 * elements without QuillBot's extension markers, so they count as QuillBot, not as the LanguageTool
 * extension (unless LanguageTool's own `[data-lt-tweaks]` is there too; markdown/archive/34-error-log-cleanup-plan.md).
 * @return The checkers found.
 */
export function detectConflicts(root: ParentNode, known: KnownChecker[] = KNOWN_CHECKERS, host = ''): KnownChecker[] {
	const found = known.filter((k) => root.querySelector(k.selector) != null);
	const covered = new Set(
		found.filter((k) => k.covers && root.querySelector(k.covers.unless) == null).map((k) => k.covers!.id),
	);
	const result = found.filter((k) => !covered.has(k.id));
	const quillbot = known.find((k) => k.id === 'quillbot');
	if (/(^|\.)quillbot\.com$/.test(host) && quillbot && root.querySelector('[data-lt-tweaks]') == null) {
		const i = result.findIndex((k) => k.id === 'languagetool');
		if (i !== -1) result.splice(i, 1, ...(result.includes(quillbot) ? [] : [quillbot]));
	}
	return result;
}

export function checkerName(id: string): string {
	return KNOWN_CHECKERS.find((k) => k.id === id)?.name ?? id;
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
	return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
