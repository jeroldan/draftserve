/**
 * @file kit.ts
 * @brief The parts Settings and the toolbar panel are built from (markdown/archive/38-own-code-plan.md):
 * cards, setting rows, buttons, checkboxes and notices, described with draftserve-page's h() and
 * styled by pages.css.
 */
import { h, type VNode } from 'draftserve-page';
import { isPanelOpen, setPanelOpen } from './panels';

/** @brief One child or a list of them; empty ones are left out. */
type Kids = Parameters<typeof h>[2];

/**
 * @brief A Settings card.
 * @param id Its section id (the target of "…in Settings" links; settingsSection.ts).
 * @param title Its heading.
 * @param children What's in it, shown only while the card is open.
 * @param extra `head`: what its heading shows instead of the title (About's logo and name); `status`: its
 * current state in a few words, shown next to the title while the card is collapsed (user, 2026-11-09).
 * @return The card: clicking its heading opens or collapses it (panels.ts).
 */
export function card(id: string, title: string, children: Kids, extra: { head?: Kids; status?: string } = {}): VNode {
	const open = isPanelOpen(id);
	const toggle = (): void => setPanelOpen(id, !open);
	return h('section', { className: open ? 'card' : 'card collapsed', id }, [
		h(
			'div',
			{
				className: 'card-head',
				attributes: { role: 'button', tabindex: '0', 'aria-expanded': String(open) },
				title: open ? 'Collapse' : 'Open',
				onclick: toggle,
				onkeydown: (e: KeyboardEvent) => {
					if (e.key !== 'Enter' && e.key !== ' ') return;
					e.preventDefault();
					toggle();
				},
			},
			[
				h('span', { className: 'card-arrow' }, open ? '▾' : '▸'),
				extra.head ?? h('h2', { className: 'card-title' }, title),
				!open && extra.status ? h('span', { className: 'card-status' }, extra.status) : null,
			],
		),
		open ? children : null,
	]);
}

/**
 * @brief How long ago a time was, for the collapsed panels' status (user, 2026-11-09).
 * @param iso The time, as ISO text.
 * @return "just now", "5 minutes ago", "2 hours ago", "3 days ago", "4 months ago", or '' when it can't be read.
 */
export function ago(iso: string): string {
	try {
		const ms = Date.now() - new Date(iso).getTime();
		if (Number.isNaN(ms)) return '';
		const minutes = Math.floor(ms / 60000);
		if (minutes < 1) return 'just now';
		if (minutes < 60) return `${count(minutes, 'minute', 'minutes')} ago`;
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return `${count(hours, 'hour', 'hours')} ago`;
		const days = Math.floor(hours / 24);
		if (days < 60) return `${count(days, 'day', 'days')} ago`;
		return `${count(Math.floor(days / 30), 'month', 'months')} ago`;
	} catch (e) {
		console.error("Draft§erve couldn't work out how long ago a time was:", e);
		return '';
	}
}

/**
 * @brief A setting: its name and explanation on the left, the control on the right.
 * @param title The setting's name.
 * @param help What it does (optional).
 * @param control The control.
 * @param id An id for "…in Settings" links (optional).
 */
export function setting(title: string, help: Kids, control: Kids, id?: string): VNode {
	return h('div', { className: 'setting', ...(id ? { id } : {}) }, [
		h('div', { className: 'setting-text' }, [h('h3', {}, title), help ? h('p', { className: 'muted' }, help) : null]),
		control,
	]);
}

/**
 * @brief A button.
 * @param label Its text.
 * @param onclick What it does.
 * @param options `main`: the page's main action (filled); `disabled`: greyed out.
 */
export function button(label: Kids, onclick: () => void, options: { main?: boolean; disabled?: boolean } = {}): VNode {
	return h('button', { type: 'button', className: options.main ? 'btn go' : 'btn', disabled: options.disabled === true, onclick }, label);
}

/**
 * @brief A checkbox.
 * @param checked Whether it's ticked.
 * @param onchange Called with the new state.
 */
export function checkbox(checked: boolean, onchange: (checked: boolean) => void): VNode {
	return h('input', {
		type: 'checkbox',
		checked,
		onchange: (e: Event) => onchange((e.currentTarget as HTMLInputElement).checked),
	});
}

/**
 * @brief "1 entry" or "3 entries".
 * @param n The count.
 * @param one The word for one ("entry").
 * @param many The word for more ("entries").
 */
export function count(n: number, one: string, many: string): string {
	return `${n} ${n === 1 ? one : many}`;
}

/**
 * @brief Downloads text as a file.
 * @param name The file name.
 * @param text Its contents.
 * @param type Its type (default JSON).
 */
export function download(name: string, text: string, type = 'application/json'): void {
	try {
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([text], { type }));
		a.download = name;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	} catch (e) {
		console.error("Draft§erve couldn't download the file:", e);
	}
}

/** @brief The time now, for file names: 2026-11-03T22-51-47. */
export function fileStamp(): string {
	return new Date().toISOString().slice(0, 19).replace(/:/g, '-');
}

/**
 * @brief Calls `changed` whenever this browser's Draft§erve storage changes.
 * @param changed Gets the names of the keys that changed.
 */
export function onStorageChange(changed: (keys: string[]) => void): void {
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area === 'local') changed(Object.keys(changes));
	});
}
