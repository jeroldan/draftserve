/**
 * @file grammarEngine.ts
 * @brief The Grammar Checker in the extension: the Rust engine, built as WebAssembly (packages/engine-wasm/), the
 * same code Draft§erve Desktop runs as a DLL. The built-in rules and the Moby word list are packed inside the
 * .wasm file.
 *
 * The .wasm file is loaded once, the first time it's needed, by the background, by Settings and by Settings'
 * timing worker. Its address is resolved against the running script's own address, so it works in the
 * background, in pages and in workers alike. Positions in findings are UTF-16 units, as JavaScript counts them.
 */
import init, { checkRules as engineCheckRules, GrammarEngine } from '../../../engine-wasm/draftserve_engine.js';
// The .wasm file's address in the built extension: the build copies it and gives its path.
import wasmPath from '../../../engine-wasm/draftserve_engine_bg.wasm?url';

/** @brief One problem found: the text from start up to end (UTF-16 positions) should be replacement. */
export interface Finding {
	/** @brief Which rule found it. */
	rule: string;
	/** @brief The rule's group, for example "Confused words" (markdown/archive/53-suggestion-metrics-plan.md, step 1). */
	group?: string;
	start: number;
	end: number;
	replacement: string;
	/** @brief What's wrong, for a person. */
	message: string;
}

/** @brief The checker's name, as findings record it (its version is in packages/engine-wasm/VERSION). */
export const NAME = 'Grammar Checker';

/** @brief Loading the .wasm file, once; tried again if it failed. */
let loading: Promise<void> | null = null;

/**
 * @brief Loads the engine's .wasm file the first time it's needed.
 * @return Resolves once the engine can be used.
 */
export function engineReady(): Promise<void> {
	loading ??= (async () => {
		const url = new URL(wasmPath, globalThis.location.href);
		await init({ module_or_path: url });
	})().catch((e) => {
		loading = null;
		console.error("Draft§erve couldn't load its Grammar Checker:", e);
		throw new Error(`The Grammar Checker couldn't be loaded: ${e instanceof Error ? e.message : String(e)}`);
	});
	return loading;
}

/** @brief The Grammar Checker made from one rules file. */
export interface Checker {
	/** @brief Every check on a sentence; problems (a rule that failed to run) go to the given log. */
	check(text: string): Finding[];
	/** @brief The ids of the regular expression rules that are on, so each can be timed on its own. */
	ruleIds(): string[];
	/** @brief One regular expression rule on a sentence. */
	checkRule(id: string, text: string): Finding[];
}

/**
 * @brief Builds the Grammar Checker.
 * @param rulesText The rules, as JSON text, or undefined for the built-in rules.
 * @param options noWords: leave out the word checks (Settings' timing of the patterns); log: where the
 * engine's problems go (a rule that failed to run, a sentence that couldn't be tagged).
 * @return The checker.
 * @throws Error A readable message naming the rule, when the rules can't be used.
 */
export async function createChecker(rulesText?: string, options: { noWords?: boolean; log?: (problem: string) => void } = {}): Promise<Checker> {
	await engineReady();
	let engine: GrammarEngine;
	try {
		engine = new GrammarEngine(rulesText, undefined, options.noWords ?? false);
	} catch (e) {
		throw new Error(typeof e === 'string' ? e : e instanceof Error ? e.message : String(e));
	}
	const log = options.log ?? ((problem: string) => console.error(`Grammar Checker: ${problem}`));
	/** @brief Reads the engine's JSON answer and logs its problems. */
	const read = (json: string): Finding[] => {
		try {
			const answer = JSON.parse(json) as { findings: Finding[]; problems: string[] };
			for (const problem of answer.problems) log(problem);
			return answer.findings;
		} catch (e) {
			log(`The Grammar Checker's answer couldn't be read: ${e instanceof Error ? e.message : String(e)}`);
			return [];
		}
	};
	return {
		check: (text) => read(engine.check(text)),
		ruleIds: () => {
			try {
				return JSON.parse(engine.ruleIds()) as string[];
			} catch (e) {
				log(`The Grammar Checker's rule list couldn't be read: ${e instanceof Error ? e.message : String(e)}`);
				return [];
			}
		},
		checkRule: (id, text) => read(engine.checkRule(id, text)),
	};
}

/**
 * @brief Checks a rules text strictly: valid JSON, only known fields, word lists that exist, built-in actions
 * and word checks, patterns that compile.
 * @param text The rules, as JSON text.
 * @return Resolves when they can be used.
 * @throws Error A readable message: where the JSON is broken, or which rule is wrong and why.
 */
export async function checkRulesText(text: string): Promise<void> {
	await engineReady();
	const problem = engineCheckRules(text);
	if (problem) throw new Error(problem);
}
