/**
 * @file matchAi.ts
 * @brief Compares the AI's findings with the Grammar Checker's (markdown/archive/53-suggestion-metrics-plan.md, step 3).
 * The same as GrammarEngine.Match in Draft§erve Desktop (windows/Draftserve.App/Portable/GrammarEngine.cs).
 */
import type { PageLint } from 'draftserve-page';

/** @brief What matchAi found. */
export type MatchResult = {
	/** The Grammar Checker's findings, with the AI's data on each one the AI agrees with. */
	grammar: PageLint[];
	/** The AI findings that match no rule (the "No rule" group). */
	aiOnly: PageLint[];
	/** How many AI findings were left out: they overlap a rule finding another AI finding already matched. */
	dropped: number;
};

/**
 * @brief The text with one fix put in.
 * @param text The whole text.
 * @param start The fix's first character.
 * @param end The character after the fix's last.
 * @param fix The new text.
 * @return The fixed text.
 */
function fixed(text: string, start: number, end: number, fix: string): string {
	return text.slice(0, start) + fix + text.slice(end);
}

/**
 * @brief An AI finding matches a rule finding when their words overlap. The rule finding is kept and gets the
 * AI's data: it agrees, its fix, whether the fix is the same (by the text each fix makes), its kind and its
 * confidence. Only the first AI finding on a rule finding counts. The AI finding is not shown as its own card
 * (markdown/archive/51-rust-engine-plan.md, decision 8).
 * @param text The checked text.
 * @param ai The AI's findings.
 * @param grammar The Grammar Checker's findings.
 * @return The rule findings, the AI-only findings, and how many were left out.
 */
export function matchAi(text: string, ai: PageLint[], grammar: PageLint[]): MatchResult {
	try {
		const out = grammar.map((g) => ({ ...g }));
		const taken = new Set<number>();
		const aiOnly: PageLint[] = [];
		let dropped = 0;
		for (const a of ai) {
			const at = out.findIndex((g) => a.span.start < g.span.end && g.span.start < a.span.end);
			if (at < 0) {
				aiOnly.push(a);
				continue;
			}
			if (taken.has(at)) {
				dropped++;
				continue;
			}
			taken.add(at);
			const g = out[at];
			const aiFix = a.suggestions[0]?.replacement_text ?? '';
			const ruleFix = g.suggestions[0]?.replacement_text ?? '';
			out[at] = {
				...g,
				aiAgrees: true,
				aiFix,
				sameFix: fixed(text, a.span.start, a.span.end, aiFix) === fixed(text, g.span.start, g.span.end, ruleFix),
				aiKind: a.severity,
				confidence: a.confidence,
			};
		}
		return { grammar: out, aiOnly, dropped };
	} catch (e) {
		console.error('Draft§erve: comparing the AI findings with the Grammar Checker findings failed', e);
		// As before plan 53: leave out each AI finding that overlaps a rule finding.
		const aiOnly = ai.filter((a) => !grammar.some((g) => a.span.start < g.span.end && g.span.start < a.span.end));
		return { grammar, aiOnly, dropped: 0 };
	}
}
