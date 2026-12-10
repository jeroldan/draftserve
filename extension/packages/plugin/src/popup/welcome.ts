/**
 * @file welcome.ts
 * @brief The toolbar panel's first-run steps (markdown/archive/38-own-code-plan.md): shown until the
 * writer clicks "Let's start writing".
 */
import { h, type VNode } from 'draftserve-page';
import { button } from '../ui/kit';

/** @brief The three steps. */
const STEPS = [
	'Start typing in any large text box — emails, docs, blog posts, you name it.',
	'Keep writing — Draft§erve quietly highlights potential hiccups as you go.',
	'Click a highlight to open focused, context‑aware suggestions.',
];

/**
 * @brief The welcome steps.
 * @param done Called when the writer is ready.
 */
export function welcome(done: () => void): VNode {
	return h('main', { className: 'welcome' }, [
		h('h2', {}, 'Welcome! Let’s see Draft§erve in action:'),
		h(
			'ol',
			{ className: 'steps' },
			STEPS.map((step, i) => h('li', {}, [h('span', { className: 'step-number' }, String(i + 1)), h('p', {}, step)])),
		),
		button("Let's start writing", done, { main: true }),
	]);
}
