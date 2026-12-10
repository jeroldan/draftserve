/**
 * @file card.ts
 * @brief The suggestion card, the "Tips Panel" (see the UI rules in .claude/CLAUDE.md; markdown/archive/38-own-code-plan.md).
 *
 * A header line ("Tips Panel" on the left, the checker's short name on the right, with the AI model in
 * its tooltip: markdown/archive/49-tips-panel-label-plan.md), a green "Replace with" block (click a suggestion to accept it), a one-line reason, examples of
 * correct usage for easily confused words (examples.ts), then a menu: Ignore, Add to dictionary
 * (spelling), See rule reference (a web search on the rule, in a new tab), Flag for review (a note
 * form that replaces the menu), See all issues.
 *
 * The card takes the focus when it opens (its first suggestion, or the Flag form's note box). When
 * it closes, the focus and the cursor go back where they were in the writer's field.
 */
import { categoryOf, findingTagTitle, type FindingSource, isAiRule, severityOf, shortFindingTag, sourceOf } from './category';
import { h, type Hook, type VNode } from './dom';
import { examplesFor } from './examples';
import { ICONS } from './icons';
import { type CheckerRecord, type PageLint, type PageSuggestion, SuggestionKind } from './lint';
import { lookupQueryForLint } from './lookup';
import type { Mark } from './marks';

/** A finding the writer thinks is wrong, saved for review (Settings → Flagged findings). */
export type FlagReport = {
	/** The sentence around the finding, at most 400 characters. */
	sentence: string;
	flagged: string;
	suggestions: string[];
	/** The card's reason, as plain text. */
	reason: string;
	category: string;
	source: FindingSource;
	rule: string;
	kind: string;
	/** Why the writer disagrees; may be empty. */
	note: string;
	/** Which checker made the finding (markdown/archive/37-checker-identity-and-model-list-plan.md); missing
	 * when it isn't known. */
	checker?: CheckerRecord;
};

/** Which finding has its "Flag for review" form open (the card is redrawn often, so the
 * state lives here). The card timing keeps the card open while it's set. */
let flagFormFor: string | null = null;

function cardKey(box: Mark): string {
	return `${box.rule}|${box.lint.span.start}|${box.lint.span.end}|${box.lint.message_html}`;
}

export function isFlagFormOpen(): boolean {
	return flagFormFor != null;
}

/** The sentence containing [start, end), trimmed to 400 characters around the finding. */
function sentenceAround(text: string, start: number, end: number): string {
	let a = start;
	while (a > 0 && !/[.!?\n]/.test(text[a - 1])) a--;
	let b = end;
	while (b < text.length && !/[.!?\n]/.test(text[b])) b++;
	if (b < text.length && text[b] !== '\n') b++;
	a = Math.max(a, start - 200);
	b = Math.min(b, end + 200);
	return text.slice(a, b).trim();
}

function plainText(html: string): string {
	return html
		.replace(/<[^>]+>/g, '')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.trim();
}

/** @brief How to put the focus and cursor back in the writer's field, saved when the card took it. */
let returnFocus: (() => void) | null = null;

/**
 * @brief Remembers where the focus and cursor are, before the card takes the focus. Nothing is
 * saved when the focus is already in a Draft§erve card or nowhere in particular.
 */
function rememberFocus(): void {
	const el = document.activeElement;
	if (!(el instanceof HTMLElement) || el === document.body || el.tagName.toLowerCase() === 'draftserve-render-box') return;
	if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
		const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = el;
		returnFocus = () => {
			el.focus({ preventScroll: true });
			if (start != null && end != null) el.setSelectionRange(start, end, direction ?? undefined);
		};
		return;
	}
	const selection = window.getSelection();
	const saved = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
	returnFocus = () => {
		el.focus({ preventScroll: true });
		const now = window.getSelection();
		if (saved && now) {
			now.removeAllRanges();
			now.addRange(saved);
		}
	};
}

/**
 * @brief Puts the focus back in the writer's field. Waits a moment, so a key still being handled
 * (Escape) finishes first.
 */
function giveFocusBack(): void {
	const back = returnFocus;
	returnFocus = null;
	if (!back) return;
	setTimeout(() => {
		try {
			back();
		} catch {
			// The page's editor replaced the nodes the cursor was in.
		}
	}, 0);
}

/** @brief The elements the card has already focused once (a redraw doesn't take the focus again). */
/** @brief The words for a rule's level on a card (markdown/archive/53-suggestion-metrics-plan.md, step 6). */
const LEVEL_TEXT: Record<string, string> = {
	strong: '●●● Strongly recommended',
	worth: '●●○ Worth considering',
	style: '●○○ Style preference',
};

const focusedOnce = new WeakSet<HTMLElement>();

/**
 * @brief A hook that focuses its element the first time it's drawn, after remembering where the
 * writer's cursor was.
 */
function focusOnDraw(): Hook {
	return {
		hook(node) {
			if (focusedOnce.has(node)) return;
			focusedOnce.add(node);
			requestAnimationFrame(() => {
				rememberFocus();
				node.focus();
			});
		},
	};
}

/** @brief The Escape key's listener for each card element that has one. */
const escapeListeners = new WeakMap<HTMLElement, (e: KeyboardEvent) => void>();

/**
 * @brief A hook that closes the card when Escape is pressed anywhere, while its element is drawn.
 * @param close What closing does.
 */
function closeOnEscape(close: () => void): Hook {
	return {
		hook(node) {
			const old = escapeListeners.get(node);
			if (old) window.removeEventListener('keydown', old);
			const listener = (e: KeyboardEvent) => {
				if (e.key === 'Escape') close();
			};
			escapeListeners.set(node, listener);
			window.addEventListener('keydown', listener);
		},
		unhook(node) {
			const listener = escapeListeners.get(node);
			if (listener) window.removeEventListener('keydown', listener);
			escapeListeners.delete(node);
		},
	};
}

function suggestionLabel(lint: PageLint, s: PageSuggestion): string {
	switch (s.kind) {
		case SuggestionKind.Remove:
			return `Remove "${lint.problem_text}"`;
		case SuggestionKind.InsertAfter:
			return `${lint.problem_text}${s.replacement_text}`;
		default:
			return s.replacement_text;
	}
}

function replaceBlock(
	box: Mark,
	apply: (s: PageSuggestion) => void,
): VNode {
	const source = shortFindingTag(box.rule, box.lint.checker);
	const sourceTitle = findingTagTitle(box.rule, box.lint.checker);
	const suggestions = box.lint.suggestions.map((s, i) =>
		h(
			'button',
			{
				className: 'ds-sugg',
				type: 'button',
				title: 'Accept this suggestion',
				onclick: () => apply(s),
				onmousedown: (e: Event) => e.preventDefault(),
				...(i === 0 ? { focusOnDraw: focusOnDraw() } : {}),
			},
			suggestionLabel(box.lint, s),
		),
	);

	return h('div', { className: 'ds-replace' }, [
		// The box's name, so it can be referred to (markdown/archive/15-cloud-and-retest-plan.md), and on the
		// same line the checker's short name, with the model in its tooltip (markdown/archive/49-tips-panel-label-plan.md).
		h('div', { className: 'ds-head' }, [
			h('span', { className: 'ds-name' }, 'Tips Panel'),
			h('span', { className: 'ds-by', title: sourceTitle }, source),
		]),
		h('div', { className: 'ds-replace-top' }, [
			h('span', {}, categoryOf(box.lint.lint_kind).action),
			h('span', { className: 'ds-tags' }, [
				severityOf(box.lint) === 'suggestion'
					? h(
							'span',
							{ className: 'ds-tag ds-tag-sugg', title: 'Optional: a style convention, not an error' },
							'Suggestion',
						)
					: h('span', {}, []),
				// The rule's level and "AI agrees" (markdown/archive/53-suggestion-metrics-plan.md, step 6).
				LEVEL_TEXT[box.lint.level ?? '']
					? h('span', { className: 'ds-tag', title: 'From your responses to this rule' }, LEVEL_TEXT[box.lint.level ?? ''])
					: h('span', {}, []),
				box.lint.aiAgrees ? h('span', { className: 'ds-tag', title: 'The AI marked the same words' }, 'AI agrees') : h('span', {}, []),
			]),
		]),
		// No automatic fix (e.g. a long sentence): don't print the text where a fix would go.
		suggestions.length > 0 ? fixRow(box.lint, suggestions) : h('span', {}, []),
	]);
}

/** The original words crossed out, then the fixes: ~~has~~ → have. Long spans show only the fix. */
function fixRow(lint: PageLint, suggestions: VNode[]): VNode {
	const original = lint.problem_text.trim();
	const suggs = h('div', { className: 'ds-suggs' }, suggestions);
	if (!original || original.length > 40) return suggs;
	return h('div', { className: 'ds-fixrow' }, [
		h('s', { className: 'ds-orig', title: 'Your text' }, original),
		h('span', { className: 'ds-arrow', attributes: { 'aria-hidden': 'true' } }, '→'),
		suggs,
	]);
}

function reason(box: Mark): VNode {
	const category = categoryOf(box.lint.lint_kind);
	return h('div', { className: 'ds-reason' }, [
		h('span', { className: 'ds-dot', style: { background: category.color } }, []),
		h('span', { className: 'ds-cat' }, category.label),
		h('span', { className: 'ds-msg', html: box.lint.message_html }, []),
	]);
}

function menuItem(iconHtml: string, label: string, onClick: () => void): VNode {
	return h(
		'button',
		{
			className: 'ds-item',
			type: 'button',
			onclick: onClick,
			onmousedown: (e: Event) => e.preventDefault(),
		},
		[h('span', { className: 'ds-icon', html: iconHtml }, []), h('span', {}, label)],
	);
}

/** "Correct usage" for easily confused words (there/their), from examples.ts. */
function examplesBlock(lint: PageLint): VNode | null {
	const first = lint.suggestions[0];
	if (!first || first.kind === SuggestionKind.Remove) return null;
	const uses = examplesFor(lint.problem_text, suggestionLabel(lint, first));
	if (!uses) return null;
	return h('div', { className: 'ds-examples' }, [
		h('div', { className: 'ds-ex-title' }, 'Correct usage'),
		...uses.map((u) =>
			h('div', { className: 'ds-ex' }, [
				h('div', {}, [h('b', {}, u.word), h('span', { className: 'ds-ex-mean' }, ` · ${u.meaning}`)]),
				h('div', { className: 'ds-ex-sent' }, u.example),
			]),
		),
	]);
}

function keepFromPage(e: KeyboardEvent) {
	if (e.key !== 'Escape') e.stopPropagation();
}

/**
 * @brief The "Flag for review" form: a note box, Flag it and Cancel. Used by the card and by the Issues List
 * (markdown/archive/54-sentence-errors-and-flag-for-review-plan.md, step B1); its styles are FLAG_FORM_CSS.
 * @param onSubmit Called with the note (may be empty) when Flag it is clicked.
 * @param onCancel Called when Cancel is clicked.
 * @param openSettings Opens Settings → Flagged findings, for the form's link.
 * @return The form.
 */
export function flagForm(onSubmit: (note: string) => void, onCancel: () => void, openSettings?: () => void): VNode {
	const noteOf = (e: Event) =>
		((e.currentTarget as HTMLElement).closest('.ds-flag')?.querySelector('textarea')?.value ?? '').trim();
	return h('div', { className: 'ds-flag' }, [
		h('label', { className: 'ds-flag-q' }, [
			'Why is this finding wrong? (optional)',
			h(
				'textarea',
				{
					rows: 3,
					placeholder: 'e.g. My wording is correct because…',
					focusOnDraw: focusOnDraw(),
					// Keys typed here must not reach the page's own shortcuts. Escape still closes the card.
					onkeydown: keepFromPage,
					onkeyup: keepFromPage,
					onkeypress: keepFromPage,
				},
				[],
			),
		]),
		h('div', { className: 'ds-flag-btns' }, [
			h(
				'button',
				{ className: 'ds-btn ds-btn-main', type: 'button', onclick: (e: Event) => onSubmit(noteOf(e)) },
				'Flag it',
			),
			h('button', { className: 'ds-btn', type: 'button', onclick: onCancel }, 'Cancel'),
		]),
		h('div', { className: 'ds-flag-info' }, [
			'Hides this finding and saves it in this browser only, for review. ',
			openSettings
				? h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); openSettings(); } }, 'See flagged findings')
				: h('span', {}, []),
		]),
	]);
}

/** @brief The "Flag for review" form's styles, shared by the card and the Issues List (step B1). */
export const FLAG_FORM_CSS = `.ds-flag{display:flex;flex-direction:column;gap:6px;padding:8px 12px}
    .ds-flag-q{display:flex;flex-direction:column;gap:4px;font-size:13px;color:#1f2328}
    .ds-flag textarea{font:inherit;font-size:13px;resize:vertical;border:1px solid #c8d1da;border-radius:6px;padding:4px 6px;background:#fff;color:#1f2328}
    .ds-flag-btns{display:flex;gap:8px}
    .ds-btn{all:unset;cursor:pointer;font-size:13px;padding:4px 12px;border-radius:6px;border:1px solid #c8d1da;color:#1f2328}
    .ds-btn:hover,.ds-btn:focus-visible{background:#f3f4f6}
    .ds-btn-main{background:#1e6fd9;border-color:#1e6fd9;color:#fff}
    .ds-btn-main:hover,.ds-btn-main:focus-visible{background:#185bb3}
    .ds-flag-info{font-size:12px;color:#57606a}
    .ds-flag-info a{color:#1e6fd9}
    @media (prefers-color-scheme:dark){
      .ds-flag-q{color:#e6edf3}.ds-flag textarea{background:#22272e;color:#e6edf3;border-color:#444c56}
      .ds-btn{color:#e6edf3;border-color:#444c56}.ds-btn:hover,.ds-btn:focus-visible{background:#2d333b}
      .ds-btn-main{background:#1e6fd9;color:#fff}.ds-flag-info{color:#9aa4af}.ds-flag-info a{color:#6cb6ff}
    }`;

/**
 * @brief The report for a flagged finding, as Settings → Flagged findings keeps it. Used by the card and the
 * Issues List (step B1).
 * @param lint The finding.
 * @param rule The rule group that found it.
 * @param note Why the writer disagrees; may be empty.
 * @return The report.
 */
export function flagReportFor(lint: PageLint, rule: string, note: string): FlagReport {
	return {
		sentence: sentenceAround(lint.source, lint.span.start, lint.span.end),
		flagged: lint.problem_text,
		suggestions: lint.suggestions.map((s) => suggestionLabel(lint, s)),
		reason: plainText(lint.message_html),
		category: categoryOf(lint.lint_kind).label,
		source: sourceOf(rule),
		rule,
		kind: lint.lint_kind,
		note,
		...(lint.checker ? { checker: { ...lint.checker } } : {}),
	};
}

function styleTag(): VNode {
	return h('style', { id: 'draftserve-card-style' }, [
		`.ds-card{
      width:300px;max-width:calc(100vw - 16px);max-height:420px;overflow-y:auto;
      background:#fff;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.14),0 1px 3px rgba(0,0,0,.08);
      padding:6px;display:flex;flex-direction:column;gap:2px;z-index:5000;pointer-events:auto;
      font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1f2328}
    .ds-replace{background:#edf7ee;border-radius:8px;padding:8px 12px 10px}
    .ds-replace-top{display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#5f6b66;margin-bottom:4px}
    .ds-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:2px}
    .ds-name{font-size:11px;color:#6b7280}
    .ds-by{font-size:11px;color:#44524a;white-space:nowrap;text-align:right;cursor:help}
    .ds-tag{background:#dfe7e1;color:#44524a;border-radius:6px;padding:1px 8px;font-size:12px}
    .ds-tags{display:inline-flex;gap:4px}
    .ds-tag-sugg{background:#fff4e0;color:#8a5a12}
    .ds-fixrow{display:flex;align-items:baseline;gap:8px}
    .ds-orig{color:#8a3b3b;font-size:15px;text-decoration-thickness:1.5px;overflow-wrap:anywhere}
    .ds-arrow{color:#5f6b66;font-size:15px}
    .ds-suggs{display:flex;flex-direction:column;align-items:flex-start;gap:2px}
    .ds-sugg{all:unset;cursor:pointer;color:#2e7d32;font-weight:700;font-size:17px;line-height:24px;border-radius:4px;padding:0 2px;margin-left:-2px}
    .ds-sugg:hover,.ds-sugg:focus-visible{background:#d5ecd7}
    .ds-nosugg{font-size:15px;font-weight:600}
    .ds-reason{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;padding:8px 12px 4px;font-size:13px;line-height:18px;color:#57606a}
    .ds-dot{width:8px;height:8px;border-radius:50%;flex:0 0 auto;align-self:center}
    .ds-cat{font-weight:600;color:#1f2328}
    .ds-msg code{background:#f1f3f5;border-radius:4px;padding:0 3px}
    .ds-item{all:unset;display:flex;align-items:center;gap:12px;cursor:pointer;padding:8px 12px;border-radius:8px;font-size:14px;color:#1f2328}
    .ds-item:hover,.ds-item:focus-visible{background:#f3f4f6}
    .ds-icon{display:inline-flex;width:14px;height:14px;color:#3b4148}
    .ds-icon svg{width:14px;height:14px}
    .ds-examples{margin:2px 12px 4px;padding:6px 10px;border-left:3px solid #c8d1da;font-size:13px;line-height:18px;color:#1f2328}
    .ds-ex-title{font-size:12px;color:#57606a;margin-bottom:2px}
    .ds-ex{padding:2px 0}
    .ds-ex-mean{color:#57606a}
    .ds-ex-sent{font-style:italic;color:#2e7d32}
    ${FLAG_FORM_CSS}
    .fade-in{animation:dsFade 100ms ease-out forwards}
    @keyframes dsFade{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:scale(1)}}
    @media (prefers-color-scheme:dark){
      .ds-card{background:#1c2128;color:#e6edf3;box-shadow:0 6px 24px rgba(0,0,0,.6)}
      .ds-replace{background:#1d3324}.ds-replace-top{color:#9fb3a6}.ds-tag{background:#2a4633;color:#cfe3d5}.ds-name{color:#9aa4af}.ds-by{color:#cfe3d5}
      .ds-sugg{color:#6fcf7c}.ds-orig{color:#e8a0a0}.ds-arrow{color:#9fb3a6}.ds-sugg:hover,.ds-sugg:focus-visible{background:#26432f}
      .ds-reason{color:#9aa4af}.ds-cat{color:#e6edf3}.ds-msg code{background:#2d333b}
      .ds-examples{color:#e6edf3;border-left-color:#444c56}.ds-ex-title,.ds-ex-mean{color:#9aa4af}.ds-ex-sent{color:#6fcf7c}
      .ds-item{color:#e6edf3}.ds-item:hover,.ds-item:focus-visible{background:#2d333b}.ds-icon{color:#c9d1d9}
    }`,
	]);
}

/** @brief What the card's buttons do, given by the page code. */
export type CardActions = {
	addToUserDictionary?: (words: string[]) => Promise<void>;
	openPanel?: (source: HTMLElement) => void;
	lookUp?: (query: string) => void;
	openOptions?: (section?: string) => Promise<void>;
	/** Save a finding the writer disagrees with (Settings → Flagged findings). */
	flagFinding?: (report: FlagReport) => Promise<void>;
};

/** @brief The card's width and its margin from the window's edge, in pixels. */
const CARD_WIDTH = 300;
const EDGE = 8;

/**
 * @brief The card for a finding, placed under its underline (above it when there's no room below).
 * @param mark The underline the card is for.
 * @param actions What the menu does.
 * @param close Closes the card.
 * @param refresh Redraws the card (the Flag form opened or closed).
 * @return The card's description.
 */
export function card(mark: Mark, actions: CardActions, close: () => void, refresh: () => void = () => {}): VNode {
	const below = mark.y + mark.height + 4;
	const above = below + 300 > window.innerHeight;
	const position: Record<string, string> = {
		position: 'fixed',
		left: `${Math.max(EDGE, Math.min(mark.x, window.innerWidth - CARD_WIDTH - EDGE))}px`,
		top: above ? '' : `${below}px`,
		bottom: above ? `${window.innerHeight - mark.y + 4}px` : '',
		transformOrigin: `${above ? 'bottom' : 'top'} left`,
	};

	const key = cardKey(mark);
	if (flagFormFor != null && flagFormFor !== key) flagFormFor = null;
	const closeCard = () => {
		flagFormFor = null;
		close();
	};
	const closeAndReturn = () => {
		giveFocusBack();
		closeCard();
	};

	const ignore = mark.ignoreLint;
	const isSpelling = categoryOf(mark.lint.lint_kind).id === 'spelling' && !isAiRule(mark.rule);
	const menu = [
		ignore ? menuItem(ICONS.trash, 'Ignore', () => ignore().then(closeAndReturn)) : undefined,
		isSpelling && actions.addToUserDictionary
			? menuItem(ICONS.book, 'Add to dictionary', () => {
					actions.addToUserDictionary!([mark.lint.problem_text]).then(closeAndReturn);
				})
			: undefined,
		actions.lookUp
			? menuItem(ICONS.search, 'See rule reference', () => actions.lookUp!(lookupQueryForLint(mark.lint, isAiRule(mark.rule))))
			: undefined,
		actions.flagFinding
			? menuItem(ICONS.flag, 'Flag for review', () => {
					flagFormFor = key;
					refresh();
				})
			: undefined,
		actions.openPanel
			? menuItem(ICONS.list, 'See all issues', () => {
					closeCard();
					actions.openPanel!(mark.source as HTMLElement);
				})
			: undefined,
	].filter((n): n is VNode => n != null);

	const flag = (note: string) => {
		const report = flagReportFor(mark.lint, mark.rule, note);
		actions.flagFinding!(report)
			// Hidden, but not counted in the suggestion metrics (markdown/archive/54-sentence-errors-and-flag-for-review-plan.md, decision 4).
			.then(() => (ignore ? ignore({ record: false }) : undefined))
			.catch((e) => console.error("Draft§erve couldn't save the flag:", e))
			.finally(closeAndReturn);
	};

	return h('div', { className: 'ds-card fade-in', style: position, closeOnEscape: closeOnEscape(closeAndReturn) }, [
		styleTag(),
		replaceBlock(mark, (s) => {
			Promise.resolve(mark.applySuggestion(s)).finally(closeCard);
		}),
		reason(mark),
		examplesBlock(mark.lint),
		flagFormFor === key && actions.flagFinding
			? flagForm(
					flag,
					() => {
						flagFormFor = null;
						refresh();
					},
					actions.openOptions ? () => void actions.openOptions!('flagged') : undefined,
				)
			: h('div', { className: 'ds-menu' }, menu),
	]);
}
