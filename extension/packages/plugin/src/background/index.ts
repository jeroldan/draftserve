import { openSettingsAt } from '../settingsSection';
import { DEFAULT_LOOKUP_ENGINE, GRAMMAR_RULE, lookupUrl, SPELLING_RULE, SuggestionKind, type PageLint, type PageLintGroups } from 'draftserve-page';
import { type AiMessage, type Answer, DONE, type Done, type LintMessage, type LogErrorMessage, type Message } from '../messages';
import {
	getDelay,
	getEditPause,
	getDictionary,
	isOnForSite,
	onByDefault,
	saveDictionary,
	savedSiteSetting,
	setDelay,
	setEditPause,
	setOnByDefault,
	setSite,
	sitesTurnedOn,
} from './siteSettings';
import { AI_GROUP, AiStage, askTabsToCheckAgain } from '../ai/aiStage';
import { CheckLog } from '../ai/checkLog';
import { matchAi } from '../ai/matchAi';
import { SuggestionData } from '../ai/suggestionData';
import { setTabNotices, tabNotices } from './reminderBadge';
import { appendError } from '../errorLog';
import { AiUnavailable } from 'draftserve-engine';
import { HubClient } from './hub';
import { CheckStage } from '../ai/checkStage';
import { GRAMMAR_CHECKER_ENABLED, GrammarStage } from '../ai/grammarStage';
import { buildGrammarChecker, GRAMMAR_RULES_KEY } from '../ai/grammarRules';
import { markPagesToReload, swapOpenPages, UPDATED_TEXT, watchPagesNotRunning } from './reloadNotice';
import { startSiteIcon } from './siteIcon';
import { onSelectionMenu, setUpSelectionMenu } from './selectionMenu';
import { readSelectionInTab } from '../selectionRead';

// Draft§erve: for the error log, to show whether the background restarted (the browser stops it
// when idle and starts it again on the next message).
const backgroundStartedAt = new Date().toISOString();

const checkLog = new CheckLog();
// Keeps the AI's settings, the ignored findings and the personal dictionary, shared by the stages
// below. Since 0.11.0 it never checks itself: the proxy it used is gone
// (markdown/archive/20-central-checking-plan.md).
const aiStage = new AiStage(checkLog);
// The AI (markdown/archive/15-cloud-and-retest-plan.md): the same AI stage, sending through Draft§erve
// Desktop, which alone talks to the AI. It shares the ignored findings and dictionary.
const cloudStage = new AiStage(checkLog, {
	shared: aiStage,
	transport: {
		send: async (body) => {
			const answer = await hub.cloudCheck(body);
			// Only this sentence failed (too long for the model, declined): it gets no findings and isn't
			// asked again, and AI checks don't pause (markdown/archive/34-error-log-cleanup-plan.md).
			if ('error' in answer && answer.oneRequest) {
				await appendError({
					what: `The AI couldn't check one sentence: ${answer.error}`,
					details: { sentenceLength: body.text.length, contextLength: body.before.length + body.after.length },
				});
				return { kind: 'too-long' };
			}
			if ('error' in answer) throw new AiUnavailable('server-error', answer.error);
			return { kind: 'ok', lints: answer.lints, data: { lints: answer.lints } };
		},
		health: async () => {
			const answer = await hub.cloudCheck();
			if ('error' in answer) throw new AiUnavailable('unreachable', answer.error);
			return { kind: 'ok', data: {} };
		},
	},
});
// Your responses to cards, and the rules' levels (markdown/archive/53-suggestion-metrics-plan.md, step 6).
const suggestionData = new SuggestionData();
// Draft§erve: the AI settings are read once at startup. If that fails, the failure goes to the
// error log and the next request that needs them reads them again (a rejected startup read was
// listed by Chrome as the extension's error, and kept the AI broken until Draft§erve restarted).
let aiStageLoad: Promise<void> | null = null;
function aiStageReady(): Promise<void> {
	aiStageLoad ??= Promise.all([checkLog.load(), aiStage.load(), cloudStage.load(), suggestionData.load()]).then(
		() => {},
		(e) => {
			aiStageLoad = null;
			void appendError({
				what: "Draft§erve couldn't read its AI settings. It reads them again on the next check.",
				details: { error: String(e) },
			});
			throw e;
		},
	);
	return aiStageLoad;
}
// Started now so the settings are ready for the first check; a failure is in the error log.
aiStageReady().catch(() => {});

// Draft§erve Desktop's hub (markdown/archive/04-windows_plan.md, step 5): connects when the user has allowed
// it, and tries again quietly while the desktop app isn't there. Checking never waits for it.
const hub = new HubClient(
	/firefox/i.test(navigator.userAgent) ? 'firefox' : 'chrome',
	reloadAfterHub,
	(what, details) => void appendError({ what, details }),
);
// Draft§erve Desktop's Text Selection Checker reads the selected text from here, with no UI Automation and
// no clipboard (markdown/archive/48-memory-use-plan.md, C6).
hub.setSelectionReader(readSelectionInTab);
hub.start().catch((e) => void appendError({ what: "Draft§erve couldn't start its Draft§erve Desktop connection.", details: { error: String(e) } }));

// All spelling and grammar checking is done by Draft§erve Desktop (markdown/archive/20-central-checking-plan.md):
// spelling, then the AI when Draft§erve Desktop lets browsers use it. The grammar model and the choice
// between it and the AI were removed in 0.12.1 (markdown/archive/23-remove-grammar-model-plan.md).
/** Why Draft§erve Desktop last couldn't check, until it's connected again. */
let desktopProblem = '';
const checkStage = new CheckStage(
	(text) => hub.check(text),
	() => aiStage.ignoredHashes(),
	() => aiStage.dictionaryWords(),
	(why) => {
		desktopProblem = why;
	},
);
// The Grammar Checker (markdown/archive/37-checker-identity-and-model-list-plan.md), switched on since 0.15.0: the
// Rust engine (markdown/archive/51-rust-engine-plan.md, step 5). It finds nothing until its checker is built from the rules
// saved in Settings (markdown/archive/46-grammar-checker-rules-and-moby-plan.md, stage C), and it's built again when those
// rules change.
const grammarStage = new GrammarStage(() => aiStage.ignoredHashes(), GRAMMAR_CHECKER_ENABLED, null);
/** Counts the builds, so a slower earlier build can't replace a later one. */
let grammarBuilds = 0;
/**
 * @brief Builds the Grammar Checker and gives it to its stage, then has open pages checked again. Nothing
 * is built while the Grammar Checker is switched off. A built-in rules file that can't be used makes the
 * build fail, which is logged.
 */
function loadGrammarChecker(): void {
	if (!GRAMMAR_CHECKER_ENABLED) return;
	const build = ++grammarBuilds;
	buildGrammarChecker((what, details) => void appendError({ what, details }))
		.then((checker) => {
			if (build !== grammarBuilds) return;
			grammarStage.use((text) => checker.check(text));
			askTabsToCheckAgain();
		})
		.catch((e) => void appendError({ what: "Draft§erve couldn't build its Grammar Checker.", details: { error: String(e) } }));
}
loadGrammarChecker();
chrome.storage.onChanged.addListener((changes, area) => {
	try {
		if (area === 'local' && GRAMMAR_RULES_KEY in changes) loadGrammarChecker();
	} catch (e) {
		void appendError({ what: "Draft§erve couldn't apply the changed grammar rules.", details: { error: String(e) } });
	}
});
// Whether Draft§erve Desktop lets browsers use the AI (true), or why not. Draft§erve Desktop says so when the
// browser connects and whenever it changes (its "aiStatus" message), so the browser never asks
// (markdown/archive/69-ai-status-without-test-requests-plan.md, step 5). Until it says, only spelling runs.
let aiAllowed: true | string = '';
hub.onAiStatus((status) => {
	const now: true | string = status.usable ? true : status.error;
	if (now === aiAllowed) return;
	aiAllowed = now;
	// Back: AI checks that paused ask at once whether they can go on.
	if (now === true) cloudStage.checkNow();
	askTabsToCheckAgain();
});
// Old settings from before 0.12.1: the checker choice and its open question.
chrome.storage.local
	.remove(['checkerChoice', 'checkerQuestion'])
	.catch((e) => void appendError({ what: "Draft§erve couldn't remove its old checker settings.", details: { error: String(e) } }));
// Pages are checked again once Draft§erve Desktop is connected: nothing was underlined while it was away.
hub.onConnected(() => {
	desktopProblem = '';
	askTabsToCheckAgain();
});

/** Whether the AI is checking grammar now, or why not. */
function aiInUse(): true | string {
	if (aiAllowed !== true) return aiAllowed || "Draft§erve hasn't heard from Draft§erve Desktop about the AI yet.";
	const status = cloudStage.status();
	if (status.state === 'offline' || status.state === 'unauthorized') return status.message ?? "The AI isn't available.";
	return true;
}

// After an update, the new copy is put into open pages, with every step logged
// (markdown/archive/24-page-swap-retest-plan.md). After an install, open pages need reloading: the toolbar
// "i" says so.
chrome.runtime.onInstalled.addListener((details) => {
	if (details.reason === 'update') {
		swapOpenPages(details.previousVersion, isOnForSite).catch(
			(e) => void appendError({ what: "Update trace: the swap of open pages stopped.", details: { error: String(e) } }),
		);
		return;
	}
	if (details.reason !== 'install') return;
	markPagesToReload(isOnForSite).catch(
		(e) => void appendError({ what: "Draft§erve couldn't look for pages that need reloading.", details: { error: String(e) } }),
	);
});

// A page where Draft§erve should run but doesn't answer gets the toolbar "!" (the user, 2026-10-26).
watchPagesNotRunning(isOnForSite);

// The update offer was removed (markdown/archive/71-packed-installs-and-default-off-plan.md, step 2): the
// browsers now update from the update URL. Its saved keys are removed once.
chrome.storage.local.remove(['updateReady', 'updateLater']).catch((e: unknown) =>
	void appendError({ what: "Draft§erve couldn't remove the old update-offer keys.", details: { error: String(e) } }),
);

/** The hub changed settings in storage: load them into the checker and the AI, then check pages again. */
async function reloadAfterHub(kinds: string[]): Promise<void> {
	if (kinds.some((k) => k === 'dictionary' || k === 'ignored' || k === 'ai')) {
		await aiStageReady();
		await aiStage.load();
		if (kinds.includes('ai')) await aiStage.setSettings(aiStage.getSettings());
		await cloudStage.load();
	}
	askTabsToCheckAgain();
}

/**
 * @brief Every message from a page (messages.ts) is answered, even when its handler fails: an
 * unanswered message makes the page's call fail with "the message channel closed" on top of the
 * error. A failure answers { kind: 'error', message }.
 */
chrome.runtime.onMessage.addListener((message, sender, reply) => {
	answer(message, sender)
		.then(reply)
		.catch((error) => {
			console.error(`Draft§erve: ${message?.kind} failed`, error);
			reply({ kind: 'error', message: String(error) });
		});
	return true;
});

// "Draft§erve Tools" in the right-click menu for selected text: Draft§erve Desktop checks it
// (markdown/archive/45-text-selection-checker-fixes-plan.md, part D). Set up at every start, replacing the last.
const reportMenu = (what: string, details: Record<string, unknown>) => void appendError({ what, details });
void setUpSelectionMenu(chrome.contextMenus, () => chrome.runtime.lastError?.message, reportMenu);
chrome.contextMenus.onClicked.addListener((info) => {
	onSelectionMenu(info, hub, reportMenu, () => openSettingsAt('desktop'));
});

// The toolbar icon is gray on tabs whose site is turned off.
startSiteIcon(isOnForSite);

/**
 * @brief The answer to a page's message.
 * @param message The message.
 * @param sender Who sent it (its tab, for checks and the error log).
 */
async function answer(message: Message, sender?: chrome.runtime.MessageSender): Promise<Answer> {
	const done = (): Done => DONE;
	switch (message.kind) {
		case 'lint':
			return lint(message, sender);
		case 'getDelay':
			return { kind: 'getDelay', delay: await getDelay() };
		case 'setDelay':
			return setDelay(message.delay).then(done);
		case 'getEditPause':
			return { kind: 'getEditPause', pause: await getEditPause() };
		case 'setEditPause':
			return setEditPause(message.pause).then(done);
		case 'getDomainStatus':
			return { kind: 'getDomainStatus', domain: message.domain, enabled: await isOnForSite(message.domain) };
		case 'setDomainStatus':
			return setSite(message.domain, message.enabled, message.overrideValue).then(done);
		case 'getDefaultStatus':
			return { kind: 'getDefaultStatus', enabled: await onByDefault() };
		case 'setDefaultStatus':
			return setOnByDefault(message.enabled).then(done);
		case 'getEnabledDomains':
			return { kind: 'getEnabledDomains', domains: await sitesTurnedOn() };
		case 'getUserDictionary':
			return { kind: 'getUserDictionary', words: await getDictionary() };
		case 'setUserDictionary':
			return setDictionary(message.words).then(done);
		case 'addToUserDictionary':
			return setDictionary([...(await getDictionary()), ...message.words]).then(done);
		case 'ignoreLint':
			// Every finding's hash starts with "ai:": the AI's, Draft§erve Desktop's ("ai:ds:") and the
			// Grammar Checker's ("ai:ts:"), so the AI stage keeps them all.
			return aiStage.ignore(message.contextHash).then(done);
		case 'getAiSettings':
		case 'setAiSettings':
		case 'getAiStatus':
		case 'getCheckLog':
		case 'setCheckLogEnabled':
		case 'clearCheckLog':
		case 'logLintEvent':
		case 'recordSuggestion':
		case 'openLookup':
			return handleAiRequest(message);
		case 'openOptions':
			return openSettingsAt(message.section).then(done);
		case 'getHubStatus':
			return { kind: 'getHubStatus', status: hub.status() };
		case 'connectHub':
			await hub.start(true);
			return { kind: 'getHubStatus', status: hub.status() };
		case 'setPageNotices':
			if (sender?.tab?.id != null) setTabNotices(sender.tab.id, message.texts);
			return DONE;
		case 'logError':
			if (message.notRunningTab != null) return logNotRunning(message).then(done);
			return appendError({
				page: message.page ?? sender?.tab?.url ?? sender?.url,
				what: message.what,
				details: message.withBackground
					? { ...message.details, backgroundStartedAt, version: chrome.runtime.getManifest().version }
					: message.details,
			}).then(done);
	}
}

/**
 * @brief Saves the personal dictionary; the stages here skip its words at once, and it reaches
 * Draft§erve Desktop through the hub.
 * @param words The words.
 */
async function setDictionary(words: string[]): Promise<void> {
	aiStage.setDictionary(await saveDictionary(words));
}

/**
 * @brief "Isn't running on this page" from the toolbar panel: logged only when nothing ordinary
 * explains it (the user's choice, markdown/archive/34-error-log-cleanup-plan.md). Explained: the tab is
 * asleep, frozen or still loading, or the page was opened before Draft§erve was installed or last
 * updated (the tab already has the "!" saying so). The panel's message and the "!" show either way.
 * @param message The panel's entry; its `page` is the site only.
 */
async function logNotRunning(message: LogErrorMessage): Promise<void> {
	try {
		const tab = await chrome.tabs.get(message.notRunningTab!);
		const frozen = (tab as chrome.tabs.Tab & { frozen?: boolean }).frozen === true;
		if (tab.discarded || frozen || tab.status !== 'complete' || tabNotices(tab.id!).includes(UPDATED_TEXT)) return;
	} catch (e) {
		// The tab is gone, or can't be read: log the entry anyway, with why it couldn't be checked.
		message = { ...message, details: { ...message.details, tabUnreadable: String(e) } };
	}
	await appendError({
		page: message.page,
		what: message.what,
		details: { ...message.details, backgroundStartedAt, version: chrome.runtime.getManifest().version },
	});
}

/**
 * @brief A page's check: Draft§erve Desktop's spelling findings, the Grammar Checker's (while it's
 * switched on), and the AI's when Draft§erve Desktop lets browsers use it, without AI findings on the
 * Grammar Checker's words. Nothing for an empty text (the content script's keep-alive) or a site that's
 * turned off.
 * @param req The text, its site and how to read it.
 * @param sender The tab, so its pages are asked to check again when answers arrive.
 */
async function lint(req: LintMessage, sender?: chrome.runtime.MessageSender): Promise<Answer> {
	if (req.text.length === 0 || !(await checksSite(req.domain, sender))) return { kind: 'lints', lints: {} };
	await aiStageReady();
	const groups: PageLintGroups = { ...checkStage.collect(req.text, sender?.tab?.id), ...grammarStage.collect(req.text) };

	if (aiAllowed === true) {
		// The AI is told which words spelling already flagged.
		const aiLints = cloudStage.collect(req.text, groups[SPELLING_RULE] ?? [], sender?.tab?.id, req.domain);
		// An AI finding on the same words as a Grammar Checker finding puts its data on the Grammar Checker's
		// card (markdown/archive/51-rust-engine-plan.md, decision 8; markdown/archive/53-suggestion-metrics-plan.md, step 3).
		const match = matchAi(req.text, aiLints, groups[GRAMMAR_RULE] ?? []);
		if (match.grammar.length > 0) groups[GRAMMAR_RULE] = match.grammar;
		if (match.aiOnly.length > 0) groups[AI_GROUP] = match.aiOnly;
	}
	// The rules' levels (markdown/archive/53-suggestion-metrics-plan.md, step 6): a hidden rule gets no card; the others get
	// their level, and the AI's different fix as a second fix.
	if (groups[GRAMMAR_RULE]) groups[GRAMMAR_RULE] = withLevels(groups[GRAMMAR_RULE]);

	return { kind: 'lints', lints: groups };
}

/**
 * @brief The Grammar Checker's findings with the rules' levels (markdown/archive/53-suggestion-metrics-plan.md, step 6). A rule
 * that is hidden, or set to Always hide, is left out. A rule with a level gets it. When the AI agrees with a
 * different fix, its fix is added as a second fix.
 * @param lints The Grammar Checker's findings.
 * @return The findings to show.
 */
function withLevels(lints: PageLint[]): PageLint[] {
	try {
		return lints
			.filter((l) => suggestionData.levelOf(l.rule)?.show ?? true)
			.map((l) => {
				const level = suggestionData.levelOf(l.rule)?.level;
				const aiFix = l.aiAgrees && l.sameFix === false && typeof l.aiFix === 'string' ? l.aiFix : null;
				const addFix = aiFix !== null && !l.suggestions.some((s) => s.replacement_text === aiFix);
				return {
					...l,
					level: level === 'strong' || level === 'worth' || level === 'style' ? level : undefined,
					suggestions: addFix ? [...l.suggestions, { kind: SuggestionKind.Replace, replacement_text: aiFix }] : l.suggestions,
				};
			});
	} catch (e) {
		void appendError({ what: "The suggestion levels couldn't be used on this check.", details: { error: String(e) } });
		return lints;
	}
}

/** "See rule reference" on a card: a web search in a new tab, with the engine chosen in Options. */
async function openLookup(query: string): Promise<void> {
	const { lookupEngine } = await chrome.storage.local.get({ lookupEngine: DEFAULT_LOOKUP_ENGINE });
	await chrome.tabs.create({ url: lookupUrl(query, lookupEngine) });
}

async function handleAiRequest(req: AiMessage): Promise<Answer> {
	await aiStageReady();
	switch (req.kind) {
		case 'getAiSettings':
			return { kind: 'getAiSettings', settings: aiStage.getSettings() };
		case 'setAiSettings':
			await aiStage.setSettings(req.settings);
			await cloudStage.load(); // the same "What to check" switches
			return DONE;
		case 'getAiStatus': {
			if (req.checkNow) cloudStage.checkNow();
			// Checking needs Draft§erve Desktop: while it can't check, the popup and panel say why.
			const why = hub.status().state === 'connected' ? desktopProblem : await hub.check('').then((a) => ('error' in a ? a.error : ''));
			const ai = aiInUse();
			return {
				kind: 'getAiStatus',
				status: {
					...cloudStage.status(),
					checker: why ? 'failed' : 'ready',
					checkerError: why,
					checkerMessage: why || undefined,
					contextChecker: ai === true ? 'cloud' : null,
					...(ai === true ? {} : { grammarWhy: ai }),
				},
			};
		}
		case 'getCheckLog':
			return {
				kind: 'getCheckLog',
				enabled: checkLog.enabled,
				count: checkLog.count(),
				entries: req.withEntries ? checkLog.all() : undefined,
			};
		case 'setCheckLogEnabled':
			await checkLog.setEnabled(req.enabled);
			return DONE;
		case 'clearCheckLog':
			await checkLog.clear();
			return DONE;
		case 'logLintEvent':
			checkLog.addEvent(req.event, req.details);
			return DONE;
		case 'recordSuggestion':
			await suggestionData.record(req.action, req.lint, req.fix);
			return DONE;
		case 'openLookup':
			await openLookup(req.query);
			return DONE;
	}
}

/**
 * @brief Whether a page on this site is checked. A frame on a site with no setting of its own
 * follows the tab's site (an editor in a frame belongs to the page around it).
 * @param site The frame's site.
 * @param sender The tab.
 */
async function checksSite(site: string, sender?: chrome.runtime.MessageSender): Promise<boolean> {
	if (await isOnForSite(site)) return true;
	if ((await savedSiteSetting(site)) !== undefined) return false;
	let tabSite: string | null = null;
	try {
		tabSite = sender?.tab?.url ? new URL(sender.tab.url).hostname : null;
	} catch {
		tabSite = null;
	}
	return tabSite != null && tabSite !== site && (await isOnForSite(tabSite));
}
