/**
 * DraftServe: "Change this in Settings" links open the Options page at the right section.
 *
 * The section is passed through storage (not a URL hash) because openOptionsPage() takes no
 * arguments and may reuse an Options tab that is already open; the page watches this key.
 */

/** Section ids on the Options page (the `id` of each card or block). */
export type SettingsSection = 'ai' | 'what-to-check' | 'check-log' | 'errors' | 'flagged' | 'conflicts' | 'desktop' | 'general' | 'sites';

export const SETTINGS_SECTION_KEY = 'settingsSection';

/** Open Options at a section. Only for extension pages (background, popup, options);
 * content scripts go through ToBackground.openOptions(section). */
export async function openSettingsAt(section?: SettingsSection): Promise<void> {
	await chrome.storage.local.set({ [SETTINGS_SECTION_KEY]: section ?? null });
	await chrome.runtime.openOptionsPage();
}

/**
 * On the Options page: scroll to the requested section and flash it, now and on later requests.
 * @param openPanel Opens a collapsed panel by its id (ui/panels.ts; plan 47).
 */
export function watchSettingsSection(openPanel: (id: string) => void = () => {}): void {
	const show = (section: unknown) => {
		if (typeof section !== 'string' || section === '') return;
		chrome.storage.local.set({ [SETTINGS_SECTION_KEY]: null });
		// A collapsed panel is opened first, also when the link points inside it (plan 47).
		try {
			const panel = document.getElementById(section)?.closest('section.card');
			if (panel?.id) openPanel(panel.id);
		} catch (e) {
			console.error("Draft§erve couldn't open the Settings panel a link points to:", e);
		}
		// Cards load their values asynchronously; give them a moment to reach full height.
		setTimeout(() => {
			const el = document.getElementById(section);
			if (!el) return;
			el.scrollIntoView({ behavior: 'smooth', block: 'start' });
			el.animate(
				[
					{ boxShadow: '0 0 0 3px rgba(245, 158, 11, 0.9)' },
					{ boxShadow: '0 0 0 3px rgba(245, 158, 11, 0)' },
				],
				{ duration: 2500, easing: 'ease-in' },
			);
		}, 150);
	};
	chrome.storage.local.get({ [SETTINGS_SECTION_KEY]: null }).then((r) => show(r[SETTINGS_SECTION_KEY]));
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area === 'local' && SETTINGS_SECTION_KEY in changes) show(changes[SETTINGS_SECTION_KEY].newValue);
	});
}
