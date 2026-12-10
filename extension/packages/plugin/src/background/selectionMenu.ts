/**
 * @file selectionMenu.ts
 * @brief "Draft§erve Tools" in the browser's right-click menu for selected text, with "Check Spelling & Grammar"
 * (markdown/archive/45-text-selection-checker-fixes-plan.md, part D), "Thesaurus" and "Rephrase"
 * (markdown/58-thesaurus-and-rephrase-plan.md, step 4), and "Spelling" and "Chat with AI"
 * (markdown/archive/67-inspiring-spelling-chat-plan.md, step 4). Browsers draw their own menus, so Draft§erve Desktop's
 * add-on can't reach them; the extension adds the items instead. Choosing one asks Draft§erve Desktop to use
 * that tool on the selection in the browser window in front, the same way its shortcut does (the hub's
 * "checkSelection" message), so its windows and Replace work here too. The browser APIs are passed in, so
 * this can be tested without a browser.
 */

/** @brief The parent item's id: "Draft§erve Tools", holding Draft§erve's items. */
export const SELECTION_MENU_ID = 'draftserve-tools';

/** @brief The parent item's text (user, 2026-11-06). */
export const SELECTION_MENU_TITLE = 'Draft§erve Tools';

/** @brief The check item's id, in the parent's submenu. */
export const CHECK_MENU_ID = 'draftserve-check';

/** @brief The check item's text (user, 2026-11-06). */
export const CHECK_MENU_TITLE = 'Check Spelling & Grammar';

/** @brief The thesaurus item's id, in the parent's submenu. */
export const THESAURUS_MENU_ID = 'draftserve-thesaurus';

/** @brief The rephrase item's id, in the parent's submenu. */
export const REPHRASE_MENU_ID = 'draftserve-rephrase';

/** @brief The Spelling item's id, in the parent's submenu (plan 67, step 4). */
export const SPELLING_MENU_ID = 'draftserve-spelling';

/** @brief The Chat item's id, in the parent's submenu (plan 67, step 4). */
export const CHAT_MENU_ID = 'draftserve-chat';

/** @brief A tool that Draft§erve Desktop opens for the selection; none means the check. */
export type SelectionTool = 'thesaurus' | 'rephrase' | 'spelling' | 'chat';

/** @brief The items under "Draft§erve Tools", in menu order: id, text, and the tool sent to Draft§erve Desktop
 * (the same names as in the chord's hint). */
const ITEMS: readonly { id: string; title: string; tool?: SelectionTool }[] = [
	{ id: CHECK_MENU_ID, title: CHECK_MENU_TITLE },
	{ id: SPELLING_MENU_ID, title: 'Spelling', tool: 'spelling' },
	{ id: THESAURUS_MENU_ID, title: 'Thesaurus', tool: 'thesaurus' },
	{ id: REPHRASE_MENU_ID, title: 'Rephrase', tool: 'rephrase' },
	{ id: CHAT_MENU_ID, title: 'Chat with AI', tool: 'chat' },
];

/** @brief The part of the browser's context menu API used here (chrome.contextMenus). */
export type MenusApi = {
	removeAll(): Promise<void> | void;
	create(properties: { id: string; title: string; contexts: ['selection']; parentId?: string }, done?: () => void): unknown;
};

/** @brief The part of the hub client used here (HubClient). */
export type SelectionHub = {
	checkSelection(editable?: boolean, tool?: SelectionTool): boolean;
	status(): { state: string };
};

/** @brief Something to record in Draft§erve's error log. */
export type Report = (what: string, details: Record<string, unknown>) => void;

/**
 * @brief Adds "Draft§erve Tools" with its 5 items under it, replacing any left from before (the background can
 * start many times).
 * @param menus The browser's context menu API.
 * @param lastError Reads the browser's last API error (chrome.runtime.lastError).
 * @param report Records a failure in the error log.
 */
export async function setUpSelectionMenu(menus: MenusApi, lastError: () => string | undefined, report: Report): Promise<void> {
	try {
		await menus.removeAll();
		const created = (title: string) => () => {
			const error = lastError();
			if (error) report(`Draft§erve couldn't add “${title}” to the right-click menu.`, { error });
		};
		menus.create({ id: SELECTION_MENU_ID, title: SELECTION_MENU_TITLE, contexts: ['selection'] }, created(SELECTION_MENU_TITLE));
		for (const item of ITEMS) {
			menus.create(
				{ id: item.id, parentId: SELECTION_MENU_ID, title: item.title, contexts: ['selection'] },
				created(`${SELECTION_MENU_TITLE} → ${item.title}`),
			);
		}
	} catch (e) {
		report(`Draft§erve couldn't add “${SELECTION_MENU_TITLE}” to the right-click menu.`, { error: String(e) });
	}
}

/**
 * @brief An item was chosen: asks Draft§erve Desktop to check the selection, or to open the Spelling, Thesaurus,
 * Rephrase or Chat window for it. When Desktop isn't connected, that's recorded in the error log and Settings → Desktop opens, where it
 * can be installed or connected.
 * @param info The menu click (only the 5 items are handled), with whether the selection is in an
 * editable field (sent on, so Draft§erve Desktop doesn't offer Replace for text that can't change).
 * @param hub The hub client.
 * @param report Records a problem in the error log.
 * @param openDesktopSettings Opens Settings → Desktop.
 * @returns True when Draft§erve Desktop was asked.
 */
export function onSelectionMenu(
	info: { menuItemId: string | number; editable?: boolean },
	hub: SelectionHub,
	report: Report,
	openDesktopSettings: () => Promise<void>,
): boolean {
	const item = ITEMS.find((i) => i.id === info.menuItemId);
	if (!item) return false;
	try {
		if (hub.checkSelection(info.editable, item.tool)) return true;
		report(`Draft§erve Desktop isn't connected, so “${item.title}” couldn't use the selected text.`, {
			state: hub.status().state,
		});
	} catch (e) {
		report(`“${item.title}” couldn't ask Draft§erve Desktop to use the selected text.`, { error: String(e) });
	}
	openDesktopSettings().catch((e) => report("Draft§erve couldn't open Settings → Desktop.", { error: String(e) }));
	return false;
}
