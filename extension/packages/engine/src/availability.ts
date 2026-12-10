/**
 * Whether the AI can be used right now, and getting it back by itself (markdown/archive/07-recovery_plan.md,
 * Part 3). Shared by the browser and VS Code.
 *
 * - A check that fails pauses AI checks, and the proxy's /health is asked every HEALTH_EVERY_MS
 *   until it's back; then `onBack` runs, so the text typed meanwhile is checked.
 * - A check that runs past the time limit doesn't pause anything when /health still answers: the
 *   AI is only slow.
 * - `problem` and `aiProblemMessage` say what's wrong, in words for the user.
 */

import { type AiProblem, AiUnavailable, checkHealth, type HealthResult, NOT_PRIVATE_MESSAGE } from './request';

/** While the AI is paused, how often to ask whether it's back. */
export const HEALTH_EVERY_MS = 15_000;
/** A check still running after this long makes the status say the AI is slow. */
export const SLOW_AFTER_MS = 20_000;
/** Asking right away (the popup opened) happens at most this often. */
const CHECK_NOW_MIN_MS = 3_000;

export type AvailabilityEvents = {
	/** The AI is back after a pause: check the text typed meanwhile. */
	onBack: () => void;
	/** The proxy rejected the token (found while checking /health). */
	onUnauthorized: () => void;
	/** The problem changed (to show the new state, and to log it). When it becomes a pause
	 * (`paused` is then true), checks still waiting should be cancelled. */
	onChange: (problem: AiProblem | undefined, detail: string) => void;
};

export class AiAvailability {
	private current?: AiProblem;
	private detailText = '';
	private timer?: ReturnType<typeof setTimeout>;
	private askedAt = 0;
	private asking = false;
	/** Checks running now: id → when it started. */
	private running = new Map<number, number>();
	private nextId = 0;

	constructor(
		private proxy: () => { proxyUrl: string; token: string },
		private events: AvailabilityEvents,
		/** Instead of the proxy's /health: how to ask whether checks can run (cloud AI asks
		 * Draft§erve Desktop, markdown/archive/15-cloud-and-retest-plan.md). */
		private health?: () => Promise<HealthResult>,
	) {}

	/** AI checks are paused (don't send any). */
	get paused(): boolean {
		return this.current != null && this.current !== 'slow';
	}

	/** What's wrong now, including a check that has been running longer than SLOW_AFTER_MS. */
	get problem(): AiProblem | undefined {
		if (this.current) return this.current;
		const now = Date.now();
		for (const started of this.running.values()) if (now - started > SLOW_AFTER_MS) return 'slow';
		return undefined;
	}

	get detail(): string {
		return this.detailText;
	}

	/** Call when a check starts; call the returned function when it ends. */
	started(): () => void {
		const id = this.nextId++;
		this.running.set(id, Date.now());
		return () => this.running.delete(id);
	}

	/** A check got an answer: the AI works. */
	ok(): void {
		if (this.current === 'slow') this.set(undefined, '');
	}

	/** A check failed with `e`. */
	failed(e: unknown): void {
		const problem = e instanceof AiUnavailable ? e.problem : 'server-error';
		const detail = e instanceof Error ? e.message : String(e);
		if (problem === 'slow') {
			// Already paused for a firmer reason: a check that ran out of time doesn't change that.
			if (this.paused) return;
			// Over the time limit: paused only if /health doesn't answer either.
			this.set('slow', detail);
			this.ask();
			return;
		}
		this.set(problem, detail);
		this.watch();
	}

	/** Ask /health now, if the AI is paused or slow (the popup opened). */
	checkNow(): void {
		if (this.current && Date.now() - this.askedAt >= CHECK_NOW_MIN_MS) this.ask();
	}

	/** New settings: forget what was wrong and start again. */
	reset(): void {
		clearTimeout(this.timer);
		this.timer = undefined;
		this.current = undefined;
		this.detailText = '';
	}

	private set(problem: AiProblem | undefined, detail: string): void {
		const changed = problem !== this.current;
		this.current = problem;
		this.detailText = detail;
		if (changed) this.events.onChange(problem, detail);
	}

	/** Keep asking /health until the AI is back. */
	private watch(): void {
		if (this.timer) return;
		this.timer = setTimeout(() => {
			this.timer = undefined;
			this.ask();
		}, HEALTH_EVERY_MS);
	}

	private async ask(): Promise<void> {
		if (this.asking) return;
		this.asking = true;
		this.askedAt = Date.now();
		const wasPaused = this.paused;
		try {
			const { proxyUrl, token } = this.proxy();
			const r = this.health ? await this.health() : await checkHealth(proxyUrl, token);
			if (r.kind === 'unauthorized') {
				this.reset();
				this.events.onUnauthorized();
				return;
			}
			// Up. After a pause, check what was typed meanwhile; "slow" stays until a check answers.
			if (wasPaused) {
				this.reset();
				this.events.onChange(undefined, '');
				this.events.onBack();
			}
		} catch (e) {
			this.set(e instanceof AiUnavailable ? e.problem : 'server-error', e instanceof Error ? e.message : String(e));
			this.watch();
		} finally {
			this.asking = false;
		}
	}
}

/** What's wrong, in words for the user. `proxyUrl` names the server. */
export function aiProblemMessage(problem: AiProblem, proxyUrl: string): string {
	let host = proxyUrl;
	try {
		host = new URL(proxyUrl).hostname;
	} catch {
		// Not a URL: show it as it is.
	}
	switch (problem) {
		case 'slow':
			return 'The AI is taking longer than usual. Spelling and grammar checks still work.';
		case 'unreachable':
			return `AI checks are paused: Draft§erve can't reach the AI server at ${host}. Spelling and grammar checks still work. Draft§erve reconnects by itself when the server is back.`;
		case 'model-down':
			return "AI checks are paused: the AI server is on, but its model isn't running. Spelling and grammar checks still work. Draft§erve reconnects by itself when it's back.";
		case 'server-error':
			return `AI checks are paused: the AI server at ${host} reported a problem. Spelling and grammar checks still work. Draft§erve keeps trying.`;
		case 'not-private':
			return `AI checks are off: ${host} isn't on your own network. ${NOT_PRIVATE_MESSAGE}`;
	}
}

export const TOKEN_REJECTED_MESSAGE = "The AI server rejected Draft§erve's token. Check the token in Settings → AI.";

export const CHECKER_FAILED_MESSAGE =
	"Spelling and grammar checks are paused: Draft§erve couldn't load its checker file. It keeps trying. If this lasts, make sure this computer can reach the folder Draft§erve was installed from, then reload Draft§erve on the extensions page.";
