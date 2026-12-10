/**
 * @file selectionRead.ts
 * @brief Reads the text selected in the browser for Draft§erve Desktop's Text Selection Checker
 * (markdown/archive/48-memory-use-plan.md, C6). Draft§erve Desktop uses no UI Automation (it turned on Firefox's
 * accessibility engine, which then grew without limit) and no clipboard for browsers: it sends the hub's
 * "selectionQuery", the background asks the tab in front (readSelectionInTab), and the content script in
 * the frame that has the selection answers (selectedInPage). Ctrl+Alt+D and the browser's
 * "Draft§erve Tools" right-click item both use this one path.
 */
import type { SelectionRead } from './background/hub';

/** @brief The message the background sends to the tab's content scripts. */
export const SELECTION_MESSAGE = 'draftserveSelection';

/** @brief The input types whose value is text that a person writes. */
const TEXT_INPUTS = /^(?:text|search|url|email|tel|)$/i;

/**
 * @brief The text selected in this frame, and whether it can be changed. Only the frame that has the
 * focus and a selection answers, so the other frames of the page stay quiet.
 * @return The text and whether it can be changed, or null when this frame has no selection.
 */
export function selectedInPage(): { text: string; editable: boolean } | null {
	try {
		if (!document.hasFocus()) return null;
		const el = document.activeElement;
		// A frame inside this one has the focus: that frame answers.
		if (el instanceof HTMLIFrameElement || el instanceof HTMLFrameElement) return null;
		if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUTS.test(el.type))) {
			const { selectionStart: from, selectionEnd: to } = el;
			if (from == null || to == null || to <= from) return null;
			return { text: el.value.slice(from, to), editable: !el.readOnly && !el.disabled };
		}
		const text = window.getSelection()?.toString() ?? '';
		if (!text) return null;
		return { text, editable: el instanceof HTMLElement && el.isContentEditable };
	} catch (e) {
		console.error('Draft§erve: reading the selected text failed', e);
		return null;
	}
}

/**
 * @brief Asks the tab in front of the last focused browser window for its selected text.
 * @return The text and whether it can be changed; empty text when nothing is selected; or why it can't be read.
 */
export async function readSelectionInTab(): Promise<SelectionRead> {
	try {
		const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
		if (tab?.id == null) return { error: 'the browser has no tab in front.' };
		const { reply, error } = await new Promise<{ reply: unknown; error: string }>((resolve) => {
			chrome.tabs.sendMessage(tab.id!, { kind: SELECTION_MESSAGE }, (answer: unknown) => {
				// Reading lastError keeps the browser from listing it as the extension's error.
				resolve({ reply: answer, error: chrome.runtime.lastError?.message ?? '' });
			});
		});
		if (/receiving end does not exist|could not establish connection/i.test(error))
			return { error: "Draft§erve can't read this page. Browser pages can't be read, and a page that was open before Draft§erve started must be reloaded first." };
		if (reply && typeof reply === 'object' && typeof (reply as { text?: unknown }).text === 'string') {
			const { text, editable } = reply as { text: string; editable?: unknown };
			return { text, ...(typeof editable === 'boolean' ? { editable } : {}) };
		}
		// The page has Draft§erve, but no frame has a selection.
		return { text: '' };
	} catch (e) {
		return { error: `the browser couldn't be asked for the selected text: ${String(e)}` };
	}
}
