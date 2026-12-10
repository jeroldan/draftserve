/* tslint:disable */
/* eslint-disable */

/**
 * @brief The Grammar Checker, as JavaScript sees it.
 */
export class GrammarEngine {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * @brief One regular expression rule on a sentence.
     * @param id The rule's id.
     * @param text The sentence.
     * @return JSON, as check() gives it.
     */
    checkRule(id: string, text: string): string;
    /**
     * @brief Checks one sentence.
     * @param text The sentence.
     * @return JSON: { findings: [{ rule, start, end, replacement, message }], problems: [text] }.
     */
    check(text: string): string;
    /**
     * @brief The rules and word lists, for the Test Lab's tabs.
     * @return JSON: { rules, lists }.
     */
    describeRules(): string;
    /**
     * @brief Builds the Grammar Checker.
     * @param rules The rules file's text, or undefined for the built-in rules.
     * @param words The word list's text, or undefined for the built-in list.
     * @param noWords True to leave the word rules out (no word list at all).
     * @return The engine, or an error naming the rule.
     */
    constructor(rules?: string | null, words?: string | null, no_words?: boolean | null);
    /**
     * @brief The ids of the regular expression rules that are on.
     * @return JSON: [id].
     */
    ruleIds(): string;
}

/**
 * @brief Tags and parses a text with the built-in word list, for the Test Lab's Sentence tab.
 * @param text The text.
 * @return JSON: { words, nounPhrases } or { error }.
 */
export function analyze(text: string): string;

/**
 * @brief Tags and parses tokens with the built-in word list, for the Test Lab's Sentence tool.
 * @param tokens JSON: [{ text, start? }].
 * @return JSON: [{ text, start?, pos, features, guess, head, role }] or { error }.
 */
export function analyzeTokens(tokens: string): string;

/**
 * @brief The built-in rules file's text, for the Settings editor's Reset.
 * @return The text.
 */
export function builtInRules(): string;

/**
 * @brief The certified AI server software list, as built in (markdown/archive/66-certified-servers-plan.md, step 2).
 * @return {"servers": [...]} or {"error": "..."} as JSON text.
 */
export function certifiedServers(): string;

/**
 * @brief Checks a rules file's text strictly.
 * @param rules The rules file's text.
 * @return The error naming the rule, or undefined when the rules can be used.
 */
export function checkRules(rules: string): string | undefined;

/**
 * @brief The sentence with the findings applied.
 * @param text The sentence.
 * @param findings JSON: the findings, as check() gives them.
 * @return The corrected sentence (the text unchanged when the findings can't be read).
 */
export function correct(text: string, findings: string): string;

/**
 * @brief Whether a server's answer matches a software entry (the Test Lab gives the file's entry as it is now).
 * @param answer The text the server gave for the signature's endpoint.
 * @param server One entry of the list, as JSON text.
 * @return {"matches": true|false} or {"error": "..."} as JSON text.
 */
export function matchesSignature(answer: string, server: string): string;

/**
 * @brief The loaded model's facts, from llama-server's answers (markdown/archive/63-model-profiles-plan.md).
 * @param props The text of GET /props.
 * @param models The text of GET /v1/models.
 * @return {"facts": {...}} or {"error": "..."} as JSON text.
 */
export function modelFacts(props: string, models: string): string;

/**
 * @brief A profile's hash ID from its facts.
 * @param facts The facts as JSON text.
 * @return {"id": "<64 hex characters>"} or {"error": "..."} as JSON text.
 */
export function modelId(facts: string): string;

/**
 * @brief The noun phrases of some words, for the Test Lab's Sentence tool.
 * @param words JSON: [{ text, ... }].
 * @return JSON: [{ start, end, head }] or { error }.
 */
export function nounPhrases(words: string): string;

/**
 * @brief Where a sentence's opening starts after an interjection, for the Test Lab's Sentence tool.
 * @param words JSON: [{ text, ... }].
 * @return JSON: the position, or { error }.
 */
export function openingOf(words: string): string;

/**
 * @brief Which certified AI server software answered, from its GET /props answer.
 * @param props The text of GET /props (empty when there was none).
 * @return {"server": "llama.cpp"} or {"server": null} as JSON text.
 */
export function serverCertified(props: string): string;

/**
 * @brief Tags tokens with the built-in word list, for the Test Lab's Sentence tool.
 * @param tokens JSON: [{ text, start? }].
 * @return JSON: [{ text, start?, pos, features, guess }] or { error }.
 */
export function tag(tokens: string): string;

/**
 * @brief The writing test's kinds of sentence the checks cover.
 * @return JSON: [kind].
 */
export function testedTypes(): string;

/**
 * @brief Splits a text into tokens, for the Test Lab's Sentence tool (markdown/archive/56-finish-plans-51-54-55-plan.md, step 6b).
 * @param text The text.
 * @return JSON: [{ text, start }] (UTF-16 units) or { error }.
 */
export function tokenize(text: string): string;

/**
 * @brief The engine's version.
 * @return The version.
 */
export function version(): string;

/**
 * @brief The word sets the Test Lab's Sentence tool reads.
 * @return JSON: { ERROR, HAVE, LINKING, MODALS, VERB_FORMS }.
 */
export function wordSets(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_grammarengine_free: (a: number, b: number) => void;
    readonly analyze: (a: number, b: number) => [number, number];
    readonly analyzeTokens: (a: number, b: number) => [number, number];
    readonly builtInRules: () => [number, number];
    readonly certifiedServers: () => [number, number];
    readonly checkRules: (a: number, b: number) => [number, number];
    readonly correct: (a: number, b: number, c: number, d: number) => [number, number];
    readonly grammarengine_check: (a: number, b: number, c: number) => [number, number];
    readonly grammarengine_checkRule: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly grammarengine_describeRules: (a: number) => [number, number];
    readonly grammarengine_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly grammarengine_ruleIds: (a: number) => [number, number];
    readonly matchesSignature: (a: number, b: number, c: number, d: number) => [number, number];
    readonly modelFacts: (a: number, b: number, c: number, d: number) => [number, number];
    readonly modelId: (a: number, b: number) => [number, number];
    readonly nounPhrases: (a: number, b: number) => [number, number];
    readonly openingOf: (a: number, b: number) => [number, number];
    readonly serverCertified: (a: number, b: number) => [number, number];
    readonly tag: (a: number, b: number) => [number, number];
    readonly testedTypes: () => [number, number];
    readonly tokenize: (a: number, b: number) => [number, number];
    readonly version: () => [number, number];
    readonly wordSets: () => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
