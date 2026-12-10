/**
 * @file about.ts
 * @brief Settings → About: the name, the version and the disclaimer
 * (markdown/archive/33-settings-page-plan.md). Collapsed, it still shows the logo, name and version.
 */
import { h, type VNode } from 'draftserve-page';
import logo from '/icons/draftserve-icon.svg';
import { card } from '../../ui/kit';
import type { Section } from './section';

/** @brief The extension's version, or '' when the browser can't say. */
function version(): string {
	try {
		return chrome.runtime.getManifest().version;
	} catch (e) {
		console.error("Draft§erve couldn't read its version:", e);
		return '';
	}
}

export class About implements Section {
	private readonly version = version();

	start(): void {}

	view(): VNode {
		// The logo and name stay in the heading; the disclaimer is the part that collapses (panels.ts).
		return card(
			'about',
			'About',
			h('div', {}, [
				h('h2', { className: 'heading' }, h('b', {}, 'Disclaimer')),
				h(
					'p',
					{ className: 'small' },
					"Draft§erve's grammar and spell checker is built for common US English used in daily writing. The text that is checked should be sentences Americans typically write. If the checker fails on unusual wording, that's treated as outside its intended scope, not automatically as a bug.",
				),
			]),
			{
				head: h('div', { className: 'about-head' }, [
					h('img', { src: logo, alt: 'Draft§erve logo' }),
					h('div', {}, [
						h('h1', {}, ['Draft§erve ', h('span', { className: 'by' }, 'by Atømiq')]),
						h('p', { className: 'muted' }, `Settings${this.version ? ` · v${this.version}` : ''}`),
					]),
				]),
				// Collapsed, it says the disclaimer is inside; the version is already in the heading.
				status: 'Disclaimer',
			},
		);
	}
}
