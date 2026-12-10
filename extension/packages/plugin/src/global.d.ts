/**
 * @file global.d.ts
 * @brief Types the build provides: imported files (images, CSS) and the values vite.config.ts sets.
 */
/// <reference types="vite/client" />

/** The Grammar Checker's version (grammar/package.json), set by vite.config.ts at build time. */
declare const __GRAMMAR_VERSION__: string;
