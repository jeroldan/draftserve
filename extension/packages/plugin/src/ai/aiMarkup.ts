/**
 * @file aiMarkup.ts
 * @brief Removes Markdown markup from an AI answer (markdown/archive/57-ai-markup-flicker-warning-plan.md, step 57a).
 * The AI sometimes marks the words it added, for example `two responses **for every 10 jobs**`. The prompt
 * does not get one more instruction (the AI ignores instructions when it gets too many), so this code
 * removes the markers with fixed rules. Draft§erve Desktop has the same rules in
 * `windows/Draftserve.App/Portable/AiMarkup.cs`; keep the two the same.
 */
import { appendError } from '../errorLog';

/** @brief The markers, longest first, so that `**` goes before `*`. */
const MARKERS = ['**', '__', '~~', '*', '`'];

/**
 * @brief One pattern per marker: a pair of markers around text that starts and ends with a character
 * that is not a space, with no letter, digit or `_` just outside the pair (so `file_name` and `2*3*4`
 * stay as they are).
 */
const PATTERNS = MARKERS.map((marker) => {
	const e = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return { marker, pattern: new RegExp(`(?<![\\p{L}\\p{N}_])${e}(?=\\S)(.+?)(?<=\\S)${e}(?![\\p{L}\\p{N}_])`, 'gu') };
});

/**
 * @brief The AI's text without Markdown markers.
 * Rules: a pair of markers around text is removed (`**x**`, `__x__`, `~~x~~`, `*x*`, `` `x` ``); a
 * marker whose characters are in `original` is kept (the writer typed them); a single marker with no
 * pair is kept. When something was removed, the spaces at the start and end are removed too.
 * @param text The AI's replacement, message or topic.
 * @param original The writer's text that the AI's finding is about.
 * @return The text without markup, or `text` unchanged on an error.
 */
export function stripAiMarkup(text: string, original: string): string {
	if (!text) return text;
	try {
		let result = text;
		// Repeat for nested markers ("***x***" → "*x*" → "x"); 4 rounds are more than enough.
		for (let round = 0; round < 4; round++) {
			const before = result;
			for (const { marker, pattern } of PATTERNS) {
				if ((original ?? '').includes(marker)) continue;
				result = result.replace(pattern, '$1');
			}
			if (result === before) break;
		}
		return result === text ? text : result.trim();
	} catch (e) {
		void appendError({ what: "Draft§erve couldn't remove the markup from an AI answer.", details: { error: String(e) } });
		return text;
	}
}
