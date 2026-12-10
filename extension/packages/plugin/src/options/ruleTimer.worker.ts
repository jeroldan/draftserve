/**
 * @file ruleTimer.worker.ts
 * @brief Times each regular expression rule of a rules text on a few test sentences, for Settings → Grammar
 * rules (advanced) (markdown/archive/46-grammar-checker-rules-and-moby-plan.md, stage C). It runs in a worker so a
 * pattern that never finishes can't freeze Settings: before each rule it says which one it's starting, and
 * Settings stops the worker if that rule takes too long (sections/grammarRules.ts). The rules run in the Rust
 * engine (ai/grammarEngine.ts, markdown/archive/51-rust-engine-plan.md, step 5).
 *
 * In: { text } (the rules, as JSON text, already checked). Out, in order: { kind: 'rule', id } before
 * each rule; then { kind: 'done', slow } with the rules slower than SLOW_MS (ruleTimerShared.ts), or { kind: 'error', message }.
 */
import { createChecker } from '../ai/grammarEngine';
import { SLOW_MS, type TimerMessage } from './ruleTimerShared';

/** @brief Ordinary sentences, and long repetitive ones that make badly written patterns slow. */
const SENTENCES: readonly string[] = [
	'The dogs barks at there neighbors every morning, and its to late to stop them.',
	"She should of went to the store, but she didn't have an umbrella and it was raining.",
	'i think the the meeting is on monday.. Isnt it?',
	'Those furniture in the office belongs to the company, which has moved its staff to the new building on the corner of Main Street and Fifth Avenue last year after the old one was sold.',
	'a'.repeat(60) + '!',
	'word '.repeat(80).trim() + '.',
	'the '.repeat(60) + 'end',
	'aaaa bbbb '.repeat(40) + '?',
];

/** @brief The worker's own scope (the project's types are the page's, where self is the window). */
const scope = self as unknown as { onmessage: ((event: MessageEvent<{ text: string }>) => void) | null; postMessage(message: TimerMessage): void };

scope.onmessage = async (event) => {
	const post = (m: TimerMessage) => scope.postMessage(m);
	try {
		// Word rules are left out (no word list): they run built-in code, not patterns from the file.
		const checker = await createChecker(event.data.text, { noWords: true });
		const slow: { id: string; ms: number }[] = [];
		for (const id of checker.ruleIds()) {
			post({ kind: 'rule', id });
			let slowest = 0;
			for (const sentence of SENTENCES) {
				const start = performance.now();
				checker.checkRule(id, sentence);
				slowest = Math.max(slowest, performance.now() - start);
			}
			if (slowest > SLOW_MS) slow.push({ id, ms: Math.round(slowest) });
		}
		post({ kind: 'done', slow });
	} catch (e) {
		console.error('Timing the grammar rules failed:', e);
		post({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
	}
};
