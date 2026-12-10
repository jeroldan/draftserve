/**
 * @file toBackground.ts
 * @brief What pages ask Draft§erve's background (markdown/archive/38-own-code-plan.md): the content script,
 * the toolbar popup and Settings use these instead of sending messages themselves
 * (messages.ts lists them).
 *
 * Checks are kept for a minute by text, site and language, so a page redrawing doesn't ask again
 * for text that hasn't changed; anything that can change the findings clears them.
 */
import type { LintOptions, PageLintGroups } from 'draftserve-page';
import { LRUCache } from 'lru-cache';
import type { AiSettings, AiStatus } from './ai/aiStage';
import type { SuggestionLint } from './ai/suggestionData';
import type { HubStatus } from './background/hub';
import type { CheckLogAnswer, Message } from './messages';
import type { SettingsSection } from './settingsSection';

/**
 * @brief Sends a message to the background and returns its answer.
 * @param message The message.
 */
function send<T = any>(message: Message): Promise<T> {
	return chrome.runtime.sendMessage(message);
}

/**
 * @brief Sends a message whose answer isn't needed; a background that can't be reached is ignored
 * (it's where the error log is, so there's nowhere to report it).
 */
function sendAndForget(message: Message): void {
	send(message).catch(() => undefined);
}

/** @brief Checks asked for recently, by text, site and language. */
const checks = new LRUCache<string, Promise<PageLintGroups>>({ max: 5000, ttl: 60_000, ttlAutopurge: true });

export default class ToBackground {
	/**
	 * @brief The findings in a text.
	 * @param text The text.
	 * @param domain The page's site.
	 * @param options How the text should be read.
	 * @return The findings by rule group; none when the check failed (that's logged).
	 */
	static lint(text: string, domain: string, options?: LintOptions): Promise<PageLintGroups> {
		const key = JSON.stringify([domain, text, options?.language ?? 'markdown']);
		let answer = checks.get(key);
		if (!answer) {
			answer = send({ kind: 'lint', text, domain, options }).then((r) => {
				if (r?.kind === 'error' || r?.lints == null) {
					// Show no underlines rather than break the page; ask again next time.
					checks.delete(key);
					ToBackground.logError("A check couldn't run.", { error: r?.message ?? 'no answer' }, location.href).catch(() => undefined);
					return {} as PageLintGroups;
				}
				return r.lints as PageLintGroups;
			});
			checks.set(key, answer);
		}
		return answer;
	}

	/** @brief Forgets the kept checks, so the next pass asks again (new AI findings, say). */
	static clearLintCache(): void {
		checks.clear();
	}

	/** @brief The typing pause before checking, in ms. */
	static async getDelay(): Promise<number> {
		return (await send({ kind: 'getDelay' })).delay;
	}

	/** @brief Sets the typing pause before checking, in ms. */
	static async setDelay(delay: number): Promise<void> {
		await send({ kind: 'setDelay', delay });
	}

	/** @brief The editing pause after an accept or ignore, in ms (markdown/archive/50-editing-pause-plan.md). */
	static async getEditPause(): Promise<number> {
		return (await send({ kind: 'getEditPause' })).pause;
	}

	/** @brief Sets the editing pause after an accept or ignore, in ms. */
	static async setEditPause(pause: number): Promise<void> {
		await send({ kind: 'setEditPause', pause });
	}

	/** @brief Whether Draft§erve is on for a site. */
	static async getDomainEnabled(domain: string): Promise<boolean> {
		checks.clear();
		return (await send({ kind: 'getDomainStatus', domain })).enabled;
	}

	/**
	 * @brief Turns Draft§erve on or off for a site.
	 * @param overrideValue False: only when the site has no setting yet.
	 */
	static async setDomainEnabled(domain: string, enabled: boolean, overrideValue = true): Promise<void> {
		await send({ kind: 'setDomainStatus', domain, enabled, overrideValue });
	}

	/** @brief Whether Draft§erve is on for sites without their own setting. */
	static async getDefaultEnabled(): Promise<boolean> {
		checks.clear();
		return (await send({ kind: 'getDefaultStatus' })).enabled;
	}

	/** @brief Sets whether Draft§erve is on for sites without their own setting. */
	static async setDefaultEnabled(enabled: boolean): Promise<void> {
		await send({ kind: 'setDefaultStatus', enabled });
	}

	/** @brief The sites turned on. */
	static async getEnabledDomains(): Promise<string[]> {
		return (await send({ kind: 'getEnabledDomains' })).domains;
	}

	/** @brief Adds words to the personal dictionary. */
	static async addToUserDictionary(words: string[]): Promise<void> {
		checks.clear();
		await send({ kind: 'addToUserDictionary', words });
	}

	/** @brief Replaces the personal dictionary. */
	static async setUserDictionary(words: string[]): Promise<void> {
		checks.clear();
		await send({ kind: 'setUserDictionary', words });
	}

	/** @brief The personal dictionary. */
	static async getUserDictionary(): Promise<string[]> {
		return (await send({ kind: 'getUserDictionary' })).words;
	}

	/** @brief Ignores a finding by its hash. */
	static async ignoreHash(hash: string): Promise<void> {
		await send({ kind: 'ignoreLint', contextHash: hash });
		checks.clear();
	}

	/** @brief Whether this browser is connected to Draft§erve Desktop, and what syncs. */
	static async getHubStatus(): Promise<HubStatus> {
		return (await send({ kind: 'getHubStatus' })).status;
	}

	/** @brief Connects to Draft§erve Desktop now (after the user allowed it). */
	static async connectHub(): Promise<HubStatus> {
		return (await send({ kind: 'connectHub' })).status;
	}

	/** @brief Opens Settings, at a section when given. Done by the background, which can from any page. */
	static async openOptions(section?: SettingsSection): Promise<void> {
		await send({ kind: 'openOptions', section });
	}

	/** @brief The AI's settings. */
	static async getAiSettings(): Promise<AiSettings> {
		return (await send({ kind: 'getAiSettings' })).settings;
	}

	/** @brief Saves the AI's settings. */
	static async setAiSettings(settings: AiSettings): Promise<void> {
		checks.clear();
		await send({ kind: 'setAiSettings', settings });
	}

	/**
	 * @brief The AI's state.
	 * @param checkNow If it's paused, ask now whether it's back (the popup opened).
	 */
	static async getAiStatus(checkNow = false): Promise<AiStatus> {
		return (await send({ kind: 'getAiStatus', checkNow })).status;
	}

	/** @brief The check log's state, with its entries when asked for. */
	static getCheckLog(withEntries = false): Promise<CheckLogAnswer> {
		return send({ kind: 'getCheckLog', withEntries });
	}

	/** @brief Turns the check log on or off. */
	static async setCheckLogEnabled(enabled: boolean): Promise<void> {
		checks.clear();
		await send({ kind: 'setCheckLogEnabled', enabled });
	}

	/** @brief Empties the check log. */
	static async clearCheckLog(): Promise<void> {
		await send({ kind: 'clearCheckLog' });
	}

	/** @brief Opens a web search for `query` in a new tab (the card's "See rule reference"). */
	static openLookup(query: string): void {
		sendAndForget({ kind: 'openLookup', query });
	}

	/** @brief The page's warnings and reminders, for the "i" on the toolbar icon. */
	static setPageNotices(texts: string[]): void {
		sendAndForget({ kind: 'setPageNotices', texts });
	}

	/**
	 * @brief Adds an entry to the error log (Settings → Error log).
	 * @param what What went wrong.
	 * @param details What was found, for working out why.
	 * @param page The page it happened on (default: the sender's tab).
	 * @param withBackground Add when the background started and the version, to show a restart.
	 * @param notRunningTab "Isn't running" for this tab (dropped when an ordinary cause explains it).
	 */
	static async logError(
		what: string,
		details?: Record<string, unknown>,
		page?: string,
		withBackground = false,
		notRunningTab?: number,
	): Promise<void> {
		await send({ kind: 'logError', what, details, page, withBackground, notRunningTab });
	}

	/** @brief Records an Accept or Ignore in the check log (nothing while the log is off). */
	static logLintEvent(event: 'accept' | 'ignore', details: Record<string, unknown>): void {
		sendAndForget({ kind: 'logLintEvent', event, details });
	}

	/** @brief Records your Accept or Ignore for the suggestion service (markdown/archive/53-suggestion-metrics-plan.md, step 6). */
	static recordSuggestion(action: 'accepted' | 'ignored', lint: SuggestionLint, fix: string | null): void {
		sendAndForget({ kind: 'recordSuggestion', action, lint, fix });
	}
}
