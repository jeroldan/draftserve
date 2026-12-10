/**
 * @file messages.ts
 * @brief The messages pages send to Draft§erve's background, and its answers
 * (markdown/archive/38-own-code-plan.md). Pages send them with the functions in toBackground.ts; the
 * background answers them in background/index.ts.
 */
import type { LintOptions, PageLintGroups } from 'draftserve-page';
import type { AiSettings, AiStatus } from './ai/aiStage';
import type { SuggestionLint } from './ai/suggestionData';
import type { HubStatus } from './background/hub';
import type { SettingsSection } from './settingsSection';

/** @brief Check a text: the findings of spelling, the Grammar Checker and the AI. */
export type LintMessage = { kind: 'lint'; domain: string; text: string; options?: LintOptions };

/** @brief Settings stored in this browser: the typing pause, sites on or off, the dictionary. */
export type SettingsMessage =
	| { kind: 'getDelay' }
	| { kind: 'setDelay'; delay: number }
	| { kind: 'getEditPause' }
	| { kind: 'setEditPause'; pause: number }
	| { kind: 'getDomainStatus'; domain: string }
	/** `overrideValue` false: only set it when the site has no setting yet. */
	| { kind: 'setDomainStatus'; domain: string; enabled: boolean; overrideValue: boolean }
	| { kind: 'getDefaultStatus' }
	| { kind: 'setDefaultStatus'; enabled: boolean }
	| { kind: 'getEnabledDomains' }
	| { kind: 'getUserDictionary' }
	| { kind: 'setUserDictionary'; words: string[] }
	| { kind: 'addToUserDictionary'; words: string[] }
	| { kind: 'ignoreLint'; contextHash: string };

/** @brief Open Settings, at a section when given (settingsSection.ts). */
export type OpenOptionsMessage = { kind: 'openOptions'; section?: SettingsSection };

/** @brief The page's warnings and reminders, for the toolbar icon (background/reminderBadge.ts). */
export type SetPageNoticesMessage = { kind: 'setPageNotices'; texts: string[] };

/** @brief Add an entry to the error log (errorLog.ts). `page` defaults to the sender's tab. */
export type LogErrorMessage = {
	kind: 'logError';
	what: string;
	page?: string;
	details?: Record<string, unknown>;
	/** Add the background's start time and the extension's version to the details. */
	withBackground?: boolean;
	/** "Isn't running on this page" for this tab: the background drops the entry when an ordinary
	 * cause explains it (markdown/archive/34-error-log-cleanup-plan.md). */
	notRunningTab?: number;
};

/** @brief Draft§erve Desktop's hub (background/hub.ts). `connectHub`: connect now, after the user
 * allowed it, and answer with the status. */
export type HubMessage = { kind: 'getHubStatus' } | { kind: 'connectHub' };

/** @brief The AI stage (ai/aiStage.ts), the check log (ai/checkLog.ts) and "See rule reference". */
export type AiMessage =
	| { kind: 'getAiSettings' }
	| { kind: 'setAiSettings'; settings: AiSettings }
	/** `checkNow`: the popup opened, so if the AI is paused, ask right away whether it's back. */
	| { kind: 'getAiStatus'; checkNow?: boolean }
	| { kind: 'getCheckLog'; withEntries?: boolean }
	| { kind: 'setCheckLogEnabled'; enabled: boolean }
	| { kind: 'clearCheckLog' }
	| { kind: 'logLintEvent'; event: 'accept' | 'ignore'; details: Record<string, unknown> }
	/** Your response to a card, for the suggestion service (markdown/archive/53-suggestion-metrics-plan.md, step 6). */
	| { kind: 'recordSuggestion'; action: 'accepted' | 'ignored'; lint: SuggestionLint; fix: string | null }
	/** Open a web search in a new tab, with the engine chosen in Settings. */
	| { kind: 'openLookup'; query: string };

/** @brief Every message the background answers. */
export type Message =
	| LintMessage
	| SettingsMessage
	| OpenOptionsMessage
	| SetPageNoticesMessage
	| LogErrorMessage
	| HubMessage
	| AiMessage;

/** @brief "Done", for messages with nothing to answer. */
export type Done = { kind: 'unit' };

/** @brief The answer meaning "done". */
export const DONE: Done = { kind: 'unit' };

/** @brief The check log's state, and its entries when asked for. */
export type CheckLogAnswer = { kind: 'getCheckLog'; enabled: boolean; count: number; entries?: object[] };

/** @brief Every answer the background gives. */
export type Answer =
	| Done
	| { kind: 'lints'; lints: PageLintGroups }
	| { kind: 'getDelay'; delay: number }
	| { kind: 'getEditPause'; pause: number }
	| { kind: 'getDomainStatus'; domain: string; enabled: boolean }
	| { kind: 'getDefaultStatus'; enabled: boolean }
	| { kind: 'getEnabledDomains'; domains: string[] }
	| { kind: 'getUserDictionary'; words: string[] }
	| { kind: 'getAiSettings'; settings: AiSettings }
	| { kind: 'getAiStatus'; status: AiStatus }
	| CheckLogAnswer
	| { kind: 'getHubStatus'; status: HubStatus };
