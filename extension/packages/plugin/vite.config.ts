/**
 * @file vite.config.ts
 * @brief Builds the extension (markdown/archive/38-own-code-plan.md): `TARGET_BROWSER=firefox` into build/,
 * `TARGET_BROWSER=chrome` into build-chrome/, so both can be loaded from this machine at once. The Grammar Checker's
 * engine comes already built as WebAssembly, in packages/engine-wasm/.
 */
import { crx } from '@crxjs/vite-plugin';
import { readFileSync } from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { offIcons } from './offIcons';
import manifest from './src/manifest';

export default defineConfig(({ mode }) => {
	const browser = loadEnv(mode, process.cwd(), '').TARGET_BROWSER ?? 'chrome';
	if (browser !== 'chrome' && browser !== 'firefox') throw new Error(`Unsupported browser: ${browser} (chrome or firefox).`);
	console.log(`Building for ${browser}`);

	// The Grammar Checker's own version, from packages/engine-wasm/VERSION (written with the built engine):
	// saved with its findings when they're flagged.
	const versionFile = path.resolve(__dirname, '../engine-wasm/VERSION');
	let grammarVersion: string;
	try {
		grammarVersion = readFileSync(versionFile, 'utf8').trim();
		if (!grammarVersion) throw new Error('the file is empty');
	} catch (e) {
		throw new Error(`Couldn't read the Grammar Checker's version from ${versionFile}: ${e}`);
	}

	return {
		build: {
			minify: false,
			outDir: browser === 'firefox' ? 'build' : 'build-chrome',
			// No <link rel="modulepreload"> tags: in extension pages Chrome ignores them and logs a
			// "cross-world extension resource mismatch" for every chunk.
			modulePreload: false,
			rollupOptions: { output: { chunkFileNames: 'assets/chunk-[hash].js' } },
		},
		plugins: [
			crx({ manifest, browser }),
			// The gray toolbar icons for sites turned off (src/background/siteIcon.ts).
			offIcons(path.resolve(__dirname, 'public/icons')),
		],
		define: { __GRAMMAR_VERSION__: JSON.stringify(grammarVersion) },
		resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
		legacy: { skipWebSocketTokenCheck: true },
	};
});
