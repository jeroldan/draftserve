/**
 * @file contentScript/index.ts
 * @brief Draft§erve in a web page (markdown/archive/38-own-code-plan.md): finds the text boxes worth
 * checking, hands them to the page checker (draftserve-page), and keeps it in step with Settings and
 * with the extension's background.
 *
 * Which boxes are checked:
 * - every visible, enabled, writable textarea;
 * - every one-line text box that holds prose (textInputs.ts), not search boxes, emails and the like;
 * - every editable element, one block (paragraph) at a time, except combo boxes, code editors and
 *   fields that turn spelling off (rich editors that draw their own spelling UI are still checked);
 * - fields marked data-enable-grammarly="false" are left alone (websites put this opt-out on fields
 *   that shouldn't be checked; the attribute's name must match exactly).
 */
import { getClosestBlockAncestor, isVisible, leafNodes, PageChecker } from 'draftserve-page';
import { AI_READY_MESSAGE } from '../ai/aiStage';
import { addFlagged } from '../flagged';
import { SELECTION_MESSAGE, selectedInPage } from '../selectionRead';
import type { SettingsSection } from '../settingsSection';
import ToBackground from '../toBackground';
import { PageNotices } from './notices';
import { isProseInput } from './textInputs';

// After an update, the new copy is put into pages that still have an older one, by Firefox itself or
// by the background's swap (markdown/archive/24-page-swap-retest-plan.md). A live older copy (0.10.2 or
// later) stops when told; what an older copy drew stays on the page even when its code is gone, so
// it's removed here, before this copy draws anything. A swap that failed is logged by the background.
const STOP_EVENT = 'draftserve-stop';
const VERSION = chrome.runtime.getManifest().version;
document.dispatchEvent(new Event(STOP_EVENT));
document.querySelectorAll('draftserve-render-box, #draftserve-highlight-host, style[id^="draftserve"]').forEach((e) => e.remove());
document.documentElement.dataset.draftserveVersion = VERSION;
delete document.documentElement.dataset.draftserveRetired;

// Draft§erve Desktop's Connect page (http://127.0.0.1:47380/connect): open Settings → Desktop, where
// one click connects this browser (markdown/archive/04-windows_plan.md, step 5).
if (
	(location.hostname === '127.0.0.1' || location.hostname === 'localhost') &&
	location.port === '47380' &&
	document.querySelector('meta[name="draftserve-connect"]') != null
) {
	ToBackground.openOptions('desktop').catch((e) => console.info("Draft§erve couldn't open Settings → Desktop:", e));
}

/**
 * @brief Whether this page belongs to one of the two big blogging platforms, where Draft§erve is
 * turned on unless the writer turned it off. Recognized by the page's generator tag, its API link,
 * its host name, its CDN or its title and description (the names must match exactly).
 */
function isBloggingPlatform(): boolean {
	const host = location.hostname.toLowerCase();
	const has = (selector: string) => document.querySelector(selector) != null;
	return (
		has('meta[name="generator"][content*="WordPress"]') ||
		has('link[rel="https://api.w.org/"][href]') ||
		host === 'substack.com' ||
		host.endsWith('.substack.com') ||
		has('link[rel="preconnect"][href*="substackcdn.com"]') ||
		has('meta[property="og:title"][content*="| Substack"]') ||
		has('meta[name="description"][content*="a Substack publication"]')
	);
}
if (isBloggingPlatform()) ToBackground.setDomainEnabled(location.hostname, true, false).catch(() => undefined);

// The page asks for these about once a second while it redraws. Asking the background each time kept
// it busy and piled up messages in every open tab, so the answers are kept here and asked again only
// when they can have changed.
let delayAnswer: Promise<number> | null = null;
/** @brief The typing pause, asked once until Settings change. */
function typingPause(): Promise<number> {
	delayAnswer ??= ToBackground.getDelay().catch((e) => {
		delayAnswer = null;
		throw e;
	});
	return delayAnswer;
}

let editPauseAnswer: Promise<number> | null = null;
/**
 * @brief The editing pause after an accept or ignore (markdown/archive/50-editing-pause-plan.md), asked once
 * until Settings change.
 * @return The pause in ms.
 */
function editPause(): Promise<number> {
	editPauseAnswer ??= ToBackground.getEditPause().catch((e) => {
		editPauseAnswer = null;
		throw e;
	});
	return editPauseAnswer;
}

/** @brief How old the AI's status may be: short while it checks or the writer types, longer otherwise. */
const STATUS_BUSY_MS = 1500;
const STATUS_QUIET_MS = 10_000;
const TYPED_RECENTLY_MS = 15_000;
let status: Awaited<ReturnType<typeof ToBackground.getAiStatus>> | null = null;
let statusAt = 0;
let typedAt = 0;
document.addEventListener('input', () => (typedAt = Date.now()), true);
/** @brief The AI's status for the badge, asked again only when it may have changed. */
async function aiStatus() {
	const busy = (status?.pending ?? 0) > 0 || Date.now() - typedAt < TYPED_RECENTLY_MS;
	// A tab in the background shows nothing, so it doesn't ask.
	if (status && (document.hidden || Date.now() - statusAt < (busy ? STATUS_BUSY_MS : STATUS_QUIET_MS))) return status;
	statusAt = Date.now();
	status = await ToBackground.getAiStatus();
	return status;
}

const site = () => window.location.hostname;
const checker: PageChecker = new PageChecker((text, domain, options) => ToBackground.lint(text, domain, options), {
	ignoreLint: (hash) => ToBackground.ignoreHash(hash),
	getDelay: typingPause,
	getEditPause: editPause,
	openOptions: (section) => ToBackground.openOptions(section as SettingsSection | undefined),
	addToUserDictionary: (words) => ToBackground.addToUserDictionary(words),
	lookUp: (query) => ToBackground.openLookup(query),
	flagFinding: (report) => addFlagged(report, site()),
	getAiStatus: aiStatus,
	getPanelPosition: async () => (await chrome.storage.local.get({ panelPosition: null })).panelPosition,
	setPanelPosition: (pos) => chrome.storage.local.set({ panelPosition: pos }),
	// Where the badge was dragged, per site (page layouts differ).
	getBadgeOffset: async () => {
		const key = `badgeOffset ${site()}`;
		return (await chrome.storage.local.get({ [key]: null }))[key];
	},
	setBadgeOffset: (offset) => chrome.storage.local.set({ [`badgeOffset ${site()}`]: offset }),
	isEnabledHere: () => ToBackground.getDomainEnabled(site()),
	// Recorded only while the browser's check log is on (the background ignores it otherwise).
	onLintEvent: (event, lint, rule, replacement) => {
		// Your response, for the suggestion service (markdown/archive/53-suggestion-metrics-plan.md, step 6).
		ToBackground.recordSuggestion(event === 'accept' ? 'accepted' : 'ignored', {
			problem_text: lint.problem_text,
			lint_kind: lint.lint_kind,
			severity: lint.severity,
			topic: lint.topic,
			confidence: lint.confidence,
			rule: lint.rule,
			group: lint.group,
			aiAgrees: lint.aiAgrees,
			sameFix: lint.sameFix,
			aiKind: lint.aiKind,
			fromAi: lint.checker?.checker === 'ai',
		}, event === 'accept' ? (replacement ?? null) : null);
		ToBackground.logLintEvent(event, {
			host: site(),
			rule,
			kind: lint.lint_kind,
			severity: lint.severity ?? null,
			original: lint.problem_text,
			replacement: replacement ?? null,
			message: lint.message_html,
		});
	},
	// The storage listener below clears the underlines once this is saved.
	disableOnSite: () => ToBackground.setDomainEnabled(site(), false),
	// Other checkers on this page, and reminders of settings changed because of them.
	getNotices: () => notices.list(),
	runNotice: (noticeId, buttonId) => void notices.run(noticeId, buttonId),
});

const notices: PageNotices = new PageNotices(checker);
void notices.load();

// The badge's power button and the toolbar popup share one on/off setting per site. Whichever one
// changes it, forget kept results and redraw, so both always agree.
chrome.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return;
	// Settings may have changed: ask for the typing pause and the AI status again.
	delayAnswer = null;
	editPauseAnswer = null;
	statusAt = 0;
	const keys = Object.keys(changes);
	if (keys.some((k) => k.startsWith('domainStatus ') || k === 'defaultEnable' || k === 'showClarity')) {
		ToBackground.clearLintCache();
		checker.siteStatusChanged();
	}
	if (keys.some(PageNotices.affectedBy)) void notices.load();
});

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
	// A copy that handed over to a newer one doesn't answer for the page.
	if (retired) return;
	switch (message?.kind) {
		// The toolbar popup asks whether Draft§erve is actually running in this tab.
		case 'draftservePing':
			reply({ running: true, version: VERSION });
			return;
		// The toolbar popup shows the same warnings and reminders as the panel.
		case 'draftserveNotices':
			reply({ notices: notices.list() });
			return;
		case 'draftserveRunNotice':
			notices.run(message.noticeId, message.buttonId).then(() => reply({}));
			return true;
		// Draft§erve Desktop's Text Selection Checker asks for the selected text (markdown/archive/48-memory-use-plan.md,
		// C6). Only the frame that has the selection answers; the others stay quiet.
		case SELECTION_MESSAGE: {
			const found = selectedInPage();
			if (found) reply(found);
			return;
		}
		// The AI's findings arrived: check again to show them.
		case AI_READY_MESSAGE:
			statusAt = 0;
			ToBackground.clearLintCache();
			checker.update();
			return;
	}
});

// Once the extension is reloaded or updated, this copy in an already-open tab can't reach it any
// more, and every message fails with "Extension context invalidated". That's expected, not a fault:
// it's noted on the page quietly, so the browser doesn't list it as the extension's error.
let retired = false;
/**
 * @brief This copy stops checking the page.
 * @param how 'outdated': it lost contact (the badge and panel say to reload); 'stop': a newer copy
 * took over and this one removes what it drew.
 */
function retire(how: 'outdated' | 'stop'): void {
	const already = retired;
	if (how === 'stop') checker.stop();
	else if (!retired) checker.outdated();
	retired = true;
	if (how === 'outdated' && already) return;
	// This copy can't reach the error log any more: a note on the page, for the new copy to report.
	const root = document.documentElement;
	const note = `${VERSION} ${how} at ${new Date().toISOString()}`;
	root.dataset.draftserveRetired = root.dataset.draftserveRetired ? `${root.dataset.draftserveRetired}; ${note}` : note;
}
window.addEventListener('unhandledrejection', (event) => {
	if (String(event.reason?.message ?? event.reason).includes('Extension context invalidated')) {
		event.preventDefault();
		retire('outdated');
	}
});
document.addEventListener(STOP_EVENT, () => retire('stop'));

/** @brief How often the background is reminded this page is open, in ms. */
const KEEP_ALIVE_MS = 400;
/**
 * @brief Keeps the background awake and notices when the extension was reloaded or updated (this
 * copy loses its connection: `chrome.runtime.id` is gone). Then the underlines go, and the badge and
 * panel say to reload, unless a newer copy is put in (STOP_EVENT, Firefox).
 */
function keepAlive(): void {
	if (retired) return;
	if (!chrome.runtime?.id) {
		retire('outdated');
		return;
	}
	ToBackground.lint('', 'example.com', {}).catch(() => undefined);
	setTimeout(keepAlive, KEEP_ALIVE_MS);
}
keepAlive();

/**
 * @brief Whether a textarea is one to check.
 * @param box The textarea.
 * @param mustBeVisible Leave out boxes not on screen (when scanning; a focused box counts anyway).
 */
function wantsTextarea(box: HTMLTextAreaElement, mustBeVisible: boolean): boolean {
	if (mustBeVisible && !isVisible(box)) return false;
	return box.getAttribute('data-enable-grammarly') !== 'false' && !box.disabled && !box.readOnly;
}

/**
 * @brief Checks each visible block (paragraph) of an editable area as its own box, leaving out
 * parts the editor marks as not editable.
 * @param area The editable element.
 */
function addBlocks(area: Element): void {
	const seen = new Set<Element>();
	for (const leaf of leafNodes(area)) {
		if (leaf.parentElement?.closest('[contenteditable="false"],[disabled],[readonly]')) continue;
		const block = getClosestBlockAncestor(leaf, area);
		if (!block || seen.has(block)) continue;
		seen.add(block);
		if (isVisible(block)) checker.addTarget(block);
	}
}

/**
 * @brief Whether an editable element is one to check. Combo boxes, opted-out fields, code editors
 * and fields that turn spelling off are left alone, except rich editors that turn the browser's
 * spelling off only because they draw their own (Lexical, Quill such as a chat app's compose box,
 * and Markdown fields).
 * @param el The editable element.
 */
function wantsEditable(el: Element): boolean {
	if (el.classList.contains('cm-content') && el.closest('.cm-editor')) return false;
	if (el.matches('[role="combobox"]') || el.getAttribute('data-enable-grammarly') === 'false') return false;
	const drawsOwnSpelling =
		el.getAttribute('data-lexical-editor') === 'true' ||
		el.classList.contains('ql-editor') ||
		el.getAttribute('data-language') === 'markdown';
	return el.getAttribute('spellcheck') !== 'false' || drawsOwnSpelling;
}

/** @brief Finds the boxes on the page and hands new ones to the checker. */
function scan(): void {
	if (retired) return;
	try {
		notices.detect();
		document.querySelectorAll('textarea').forEach((box) => {
			if (wantsTextarea(box, true)) checker.addTarget(box);
		});
		// Every one-line box that holds prose (textInputs.ts).
		document.querySelectorAll<HTMLInputElement>('input[type="text" i], input:not([type])').forEach((box) => {
			if (isProseInput(box) && isVisible(box)) checker.addTarget(box);
		});
		// A blogging editor whose blocks sit inside a frame body or a wrapper.
		document.querySelectorAll('[data-testid="gutenberg-editor"], .block-editor-iframe__body').forEach(addBlocks);
		document.querySelectorAll('[contenteditable]').forEach((el) => {
			if (!wantsEditable(el)) return;
			if (el.classList.contains('ck-editor__editable')) {
				// This editor's paragraphs are its blocks.
				el.querySelectorAll('p').forEach((p) => {
					if (!p.closest('[contenteditable="false"],[disabled],[readonly]') && isVisible(p)) checker.addTarget(p);
				});
				return;
			}
			addBlocks(el);
		});
	} catch (e) {
		console.error('Draft§erve: looking for text boxes failed:', e);
	}
}

scan();
new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
// A box that was hidden when the page was scanned is checked once it gets the focus.
document.addEventListener(
	'focusin',
	(event) => {
		const target = event.target;
		if (target instanceof HTMLInputElement && isProseInput(target)) checker.addTarget(target);
		else if (target instanceof HTMLTextAreaElement && wantsTextarea(target, false)) checker.addTarget(target);
	},
	{ capture: true },
);
// Pages that build their editors late.
setTimeout(scan, 1000);
