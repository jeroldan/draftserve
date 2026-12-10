/**
 * Draft§erve: which one-line text boxes to check.
 *
 * Checking only boxes marked spellcheck="true" left out ordinary boxes such as a journal
 * entry's title, so Draft§erve checks every one-line text box except those that hold
 * something other than prose: searches, user names, email and web addresses, codes, numbers.
 */

/** What the browser fills in (the `autocomplete` attribute): none of these is prose. */
const NOT_PROSE_AUTOCOMPLETE =
	/\b(username|email|tel|url|one-time-code|postal-code|street-address|address-line\d|address-level\d|country|cc-[a-z-]+|current-password|new-password|name|given-name|family-name|nickname|organization|bday[a-z-]*)\b/;

/** Words in a box's id, name, placeholder or label that mean it isn't prose. */
const NOT_PROSE_WORDS =
	/(^|[^a-z])(search|query|q|find|filter|user(name)?|login|e-?mail|url|uri|link|website|domain|code|coupon|promo|zip|postal|phone|tel|mobile|password|captcha|token|key|otp|pin|sku|isbn|amount|price|qty|quantity)([^a-z]|$)/i;

const NOT_PROSE_INPUTMODE = new Set(['numeric', 'decimal', 'tel', 'email', 'url', 'search']);

export function isProseInput(el: HTMLInputElement): boolean {
	const type = (el.getAttribute('type') ?? 'text').toLowerCase();
	if (type !== 'text') return false;
	if (el.disabled || el.readOnly) return false;
	const spellcheck = el.getAttribute('spellcheck');
	if (spellcheck === 'true') return true; // the page asks for it
	if (spellcheck === 'false') return false;
	if (el.matches('[role="combobox"], [role="searchbox"], [list]')) return false;
	if (el.closest('[role="search"], search') != null) return false;
	if (NOT_PROSE_INPUTMODE.has((el.getAttribute('inputmode') ?? '').toLowerCase())) return false;
	if (NOT_PROSE_AUTOCOMPLETE.test((el.getAttribute('autocomplete') ?? '').toLowerCase())) return false;
	// A short limit means a code or a number, not a sentence.
	if (el.maxLength > 0 && el.maxLength < 20) return false;
	const label = el.labels?.[0]?.textContent ?? '';
	const described = [el.id, el.name, el.placeholder, el.getAttribute('aria-label') ?? '', label]
		// "entryTitle" → "entry Title", "first_name" → "first name"
		.map((s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '))
		.join(' ');
	return !NOT_PROSE_WORDS.test(described);
}
