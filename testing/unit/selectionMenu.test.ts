/**
 * @file selectionMenu.test.ts
 * @brief Checks "Draft§erve Tools → Check Spelling & Grammar" in the browser's right-click menu (plugin/src/background/selectionMenu.ts,
 * markdown/archive/45-text-selection-checker-fixes-plan.md, part D): it's added for selected text, replacing any
 * left from before; choosing Check Spelling & Grammar asks Draft§erve Desktop to check the selection; when Desktop isn't
 * connected, that's recorded and Settings → Desktop opens; failures are recorded, not hidden.
 */
import { describe, expect, test } from 'vitest';
import {
	CHECK_MENU_ID,
	CHECK_MENU_TITLE,
	type MenusApi,
	onSelectionMenu,
	SELECTION_MENU_ID,
	SELECTION_MENU_TITLE,
	setUpSelectionMenu,
} from '../../extension/packages/plugin/src/background/selectionMenu';

/** @brief A browser menu API that records what was done; `fail` makes removeAll throw. */
function fakeMenus(fail = false) {
	const calls: string[] = [];
	const created: unknown[] = [];
	const menus: MenusApi = {
		removeAll: async () => {
			calls.push('removeAll');
			if (fail) throw new Error('no menus');
		},
		create: (properties, done) => {
			calls.push('create');
			created.push(properties);
			done?.();
			return properties.id;
		},
	};
	return { menus, calls, created };
}

/** @brief An error log that keeps what was recorded. */
function fakeReport() {
	const reported: { what: string; details: Record<string, unknown> }[] = [];
	return { reported, report: (what: string, details: Record<string, unknown>) => reported.push({ what, details }) };
}

describe('Draft§erve Tools in the browser right-click menu', () => {
	test("records the browser's error when the item can't be added", async () => {
		const { menus } = fakeMenus();
		const { reported, report } = fakeReport();
		await setUpSelectionMenu(menus, () => 'duplicate id', report);
		// All 6 items report it ("Draft§erve Tools" and its 5 items; markdown/archive/67-inspiring-spelling-chat-plan.md, step 4).
		expect(reported).toHaveLength(6);
		expect(reported[0].details).toEqual({ error: 'duplicate id' });
	});

	test('records a failure to clear the old items', async () => {
		const { menus } = fakeMenus(true);
		const { reported, report } = fakeReport();
		await setUpSelectionMenu(menus, () => undefined, report);
		expect(reported).toHaveLength(1);
		expect(reported[0].details.error).toContain('no menus');
	});

	test('asks Draft§erve Desktop to check the selection when chosen', () => {
		let asked = 0;
		let opened = 0;
		const { reported, report } = fakeReport();
		const hub = { checkSelection: () => (asked++, true), status: () => ({ state: 'connected' }) };
		const result = onSelectionMenu({ menuItemId: CHECK_MENU_ID }, hub, report, async () => void opened++);
		expect(result).toBe(true);
		expect(asked).toBe(1);
		expect(opened).toBe(0);
		expect(reported).toEqual([]);
	});

	test("records it and opens Settings → Desktop when Draft§erve Desktop isn't connected", async () => {
		let opened = 0;
		const { reported, report } = fakeReport();
		const hub = { checkSelection: () => false, status: () => ({ state: 'not-running' }) };
		const result = onSelectionMenu({ menuItemId: CHECK_MENU_ID }, hub, report, async () => void opened++);
		await Promise.resolve();
		expect(result).toBe(false);
		expect(opened).toBe(1);
		expect(reported).toHaveLength(1);
		expect(reported[0].details).toEqual({ state: 'not-running' });
	});

	test('passes on whether the selection is in an editable field', () => {
		const sent: (boolean | undefined)[] = [];
		const { report } = fakeReport();
		const hub = { checkSelection: (editable?: boolean) => (sent.push(editable), true), status: () => ({ state: 'connected' }) };
		onSelectionMenu({ menuItemId: CHECK_MENU_ID, editable: false }, hub, report, async () => undefined);
		onSelectionMenu({ menuItemId: CHECK_MENU_ID, editable: true }, hub, report, async () => undefined);
		onSelectionMenu({ menuItemId: CHECK_MENU_ID }, hub, report, async () => undefined);
		expect(sent).toEqual([false, true, undefined]);
	});

	test('ignores the parent item and other menu items', () => {
		let asked = 0;
		const { reported, report } = fakeReport();
		const hub = { checkSelection: () => (asked++, true), status: () => ({ state: 'connected' }) };
		expect(onSelectionMenu({ menuItemId: SELECTION_MENU_ID }, hub, report, async () => undefined)).toBe(false);
		expect(onSelectionMenu({ menuItemId: 'something-else' }, hub, report, async () => undefined)).toBe(false);
		expect(asked).toBe(0);
		expect(reported).toEqual([]);
	});
});
