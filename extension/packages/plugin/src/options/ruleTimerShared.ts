/**
 * @file ruleTimerShared.ts
 * @brief What Settings → Grammar rules (advanced) and its timing worker (ruleTimer.worker.ts) share
 * (markdown/archive/46-grammar-checker-rules-and-moby-plan.md, stage C). Kept apart from the worker's file, so the
 * page doesn't run the worker's code by importing it.
 */

/** @brief A rule slower than this on any one test sentence is refused. */
export const SLOW_MS = 50;

/** @brief A message from the worker: the rule it's starting, the slow rules once done, or why it failed. */
export type TimerMessage = { kind: 'rule'; id: string } | { kind: 'done'; slow: { id: string; ms: number }[] } | { kind: 'error'; message: string };
