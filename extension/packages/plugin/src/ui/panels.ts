/**
 * @file panels.ts
 * @brief Which Settings panels are open (markdown/archive/47-collapsible-settings-panels-plan.md). Every panel can be
 * collapsed; Checking and General start open and the rest collapsed. What the user opens or collapses is
 * saved in this browser (chrome.storage.local) and restored the next time Settings opens.
 */
import ToBackground from '../toBackground';

/** @brief Where the panels' open or collapsed state is saved. */
export const PANELS_KEY = 'settingsPanelsOpen';

/** @brief The panels that start open; every other one starts collapsed. */
const OPEN_AT_FIRST: Readonly<Record<string, boolean>> = { ai: true, general: true };

/** @brief Each panel's state as the user left it, by section id. */
let saved: Record<string, boolean> = {};

/** @brief Redraws Settings after a change; set by startPanels(). */
let redrawPage: () => void = () => {};

/**
 * @brief Logs a problem with the panels' saved state to the error log and the console.
 * @param what What went wrong.
 * @param e The error.
 */
function logProblem(what: string, e: unknown): void {
	console.error(what, e);
	ToBackground.logError(what, { error: String(e) }, location.href).catch((err: unknown) => console.error("Draft§erve couldn't log a problem:", err));
}

/**
 * @brief Whether a panel is open now.
 * @param id The panel's section id.
 * @return True when open.
 */
export function isPanelOpen(id: string): boolean {
	return saved[id] ?? OPEN_AT_FIRST[id] ?? false;
}

/**
 * @brief Opens or collapses a panel, saves that, and redraws.
 * @param id The panel's section id.
 * @param open True to open it.
 */
export function setPanelOpen(id: string, open: boolean): void {
	try {
		if (isPanelOpen(id) === open) return;
		saved = { ...saved, [id]: open };
		redrawPage();
		chrome.storage.local.set({ [PANELS_KEY]: saved }).catch((e) => logProblem("Draft§erve couldn't save which Settings panels are open.", e));
	} catch (e) {
		logProblem("Draft§erve couldn't open or collapse a Settings panel.", e);
	}
}

/**
 * @brief Reads the saved state and redraws with it. Until then, and if it can't be read, the panels use
 * their defaults.
 * @param redraw Redraws Settings.
 */
export function startPanels(redraw: () => void): void {
	redrawPage = redraw;
	chrome.storage.local
		.get({ [PANELS_KEY]: {} })
		.then((r) => {
			const value = r[PANELS_KEY];
			if (value && typeof value === 'object') {
				saved = Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === 'boolean')) as Record<string, boolean>;
			}
			redraw();
		})
		.catch((e) => logProblem("Draft§erve couldn't read which Settings panels are open, so they use their defaults.", e));
}
