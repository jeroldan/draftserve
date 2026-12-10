/**
 * @file grammarRules.ts
 * @brief The Grammar Checker's rules in the extension (markdown/archive/46-grammar-checker-rules-and-moby-plan.md,
 * stage C; markdown/archive/51-rust-engine-plan.md, step 5). The rules are the ones saved in Settings → Grammar rules
 * (advanced), kept in chrome.storage.local under GRAMMAR_RULES_KEY as the text the user wrote, or the built-in
 * rules when none are saved. The checker is the Rust engine (grammarEngine.ts), which has the built-in rules
 * and the Moby word list packed inside it.
 *
 * Used by the background (which builds the checker) and by Settings (which checks the rules before saving).
 */
// The built-in rules, for the Settings editor's text box and its Reset. The engine has its own copy.
import builtInRules from '../../../grammar/rules/grammar-rules.json';
import { type Checker, checkRulesText, createChecker } from './grammarEngine';

/** @brief Where the rules saved in Settings are kept: the JSON text, as written. */
export const GRAMMAR_RULES_KEY = 'grammarRules';

/** @brief The built-in rules as the Settings editor shows them (tab-indented, like the rules file). */
export function builtInRulesText(): string {
	return JSON.stringify(builtInRules, null, '\t');
}

/**
 * @brief Checks a rules text: parses the JSON and checks it strictly (only known fields, word lists that
 * exist, built-in actions and word checks).
 * @param text The rules, as JSON text.
 * @return Resolves when the rules can be used.
 * @throws Error A readable message: where the JSON is broken, or which rule is wrong and why.
 */
export async function readRules(text: string): Promise<void> {
	await checkRulesText(text);
}

/**
 * @brief The rules text saved in Settings.
 * @return The saved text, or null when none is saved (the built-in rules are used).
 */
export async function savedRulesText(): Promise<string | null> {
	try {
		const saved = (await chrome.storage.local.get({ [GRAMMAR_RULES_KEY]: null }))[GRAMMAR_RULES_KEY];
		return typeof saved === 'string' ? saved : null;
	} catch (e) {
		console.error("Draft§erve couldn't read the saved grammar rules:", e);
		throw e;
	}
}

/**
 * @brief Builds the Grammar Checker from the rules saved in Settings. Saved rules that can't be used are
 * replaced by the built-in ones, and the problem is logged; Settings shows it with its Reset button.
 * @param log Writes to the error log (the background's appendError).
 * @return The checker.
 */
export async function buildGrammarChecker(log: (what: string, details: Record<string, unknown>) => void): Promise<Checker> {
	// Pages are checked as they're typed in, so each different problem is logged once per checker, not at every check.
	const seen = new Set<string>();
	const problems = (problem: string) => {
		if (seen.has(problem)) return;
		seen.add(problem);
		log('The Grammar Checker had a problem.', { problem });
	};
	let saved: string | null = null;
	try {
		saved = await savedRulesText();
	} catch (e) {
		log("The Grammar Checker couldn't read the rules saved in Settings, so it uses the built-in rules.", { error: String(e) });
	}
	if (saved !== null) {
		try {
			return await createChecker(saved, { log: problems });
		} catch (e) {
			log("The grammar rules saved in Settings can't be used, so the Grammar Checker uses the built-in rules. Settings → Grammar rules (advanced) shows the problem and can reset them.", {
				error: e instanceof Error ? e.message : String(e),
			});
		}
	}
	return createChecker(undefined, { log: problems });
}
