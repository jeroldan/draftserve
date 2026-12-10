/**
 * @file vitest.config.ts
 * @brief The fast TypeScript tests of the extension's own code (unit/).
 *
 * The extension's workspace packages are found by name, from their sources, so the extension's own
 * modules can be tested here (markdown/archive/37-checker-identity-and-model-list-plan.md); the Grammar
 * Checker's version is set as the extension's build sets it (from extension/packages/engine-wasm/VERSION).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** @brief A path in the repository, from this folder. */
const inRepo = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** @brief The Grammar Checker's version, from the built engine's VERSION file (as plugin/vite.config.ts reads it). */
let grammarVersion: string;
try {
	grammarVersion = readFileSync(inRepo('../extension/packages/engine-wasm/VERSION'), 'utf8').trim();
	if (!grammarVersion) throw new Error('the file is empty');
} catch (e) {
	throw new Error(`Couldn't read the Grammar Checker's version from extension/packages/engine-wasm/VERSION: ${e}`);
}

export default defineConfig({
	define: {
		__GRAMMAR_VERSION__: JSON.stringify(grammarVersion),
	},
	resolve: {
		alias: {
			'draftserve-page': inRepo('../extension/packages/page/src/index.ts'),
			'draftserve-engine': inRepo('../extension/packages/engine/src/index.ts'),
		},
	},
	test: {
		include: ['unit/**/*.test.ts'],
	},
});
