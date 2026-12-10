// Refresh every copy of the Draft§erve logo from the SVGs in images/logo/.
//
//   cd extension && xvfb-run -a node scripts/update-logo.mjs
//
// Uses:
//   images/logo/draftserve-icon.svg        -> popup/Options logo, PNG icons 48-512 px
//   images/logo/draftserve-icon-small.svg  -> badge/panel logo (inline), PNG icons 16 and 32 px
//
// Then rebuild the browser extensions (npx pnpm@9 build:firefox, npx pnpm@9 build:chrome) and reload them.
// Renders with any installed Chromium (see findChrome); CHROME=/path/to/chrome picks one.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../packages/plugin/node_modules/playwright/index.mjs';

const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const designs = path.resolve(ext, '../images/logo');
const icons = path.join(ext, 'packages/plugin/public/icons');
const inline = path.join(ext, 'packages/page/src/draftserveIcon.ts');

/**
 * A Chromium to render with: $CHROME, else the build this Playwright version expects, else any
 * Playwright Chromium already downloaded (Playwright updates often move to a newer build number
 * without downloading it), else the system Chromium.
 */
function findChrome() {
	if (process.env.CHROME) return process.env.CHROME;
	const candidates = [chromium.executablePath()];
	const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
	if (fs.existsSync(cache)) {
		const builds = fs
			.readdirSync(cache)
			.filter((d) => /^chromium-\d+$/.test(d))
			.sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
		for (const d of builds) {
			for (const sub of ['chrome-linux', 'chrome-linux64', 'chrome-win', 'chrome-mac']) {
				candidates.push(path.join(cache, d, sub, process.platform === 'win32' ? 'chrome.exe' : 'chrome'));
			}
		}
	}
	candidates.push('/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome');
	const found = candidates.find((c) => c && fs.existsSync(c));
	if (!found) throw new Error('No Chromium found. Run: npx playwright install chromium (or set CHROME=/path/to/chrome)');
	return found;
}

const read = (name) => fs.readFileSync(path.join(designs, name), 'utf8');
const big = read('draftserve-icon.svg');
const small = read('draftserve-icon-small.svg');

// 1. SVG copies used by the popup and Options pages.
fs.writeFileSync(path.join(icons, 'draftserve-icon.svg'), big);
fs.writeFileSync(path.join(icons, 'draftserve-icon-small.svg'), small);

// 2. Inline copy for the badge and panel (content scripts can't load extension files easily).
const scalable = small
	.replace(/<\?xml[^>]*>\s*/, '')
	.replace(/\s*<title>[\s\S]*?<\/title>/, '') // no browser tooltip over the badge
	.replace(/\s(width|height)="[^"]*"/g, (m, attr, offset, s) =>
		offset < s.indexOf('>') ? ` ${attr}="100%"` : m,
	);
fs.writeFileSync(
	inline,
	`// Generated from images/logo/draftserve-icon-small.svg by extension/scripts/update-logo.mjs.\nexport default \`${scalable.trim()}\`;\n`,
);

// 3. PNG icons for the toolbar, add-ons page and store listings.
const browser = await chromium.launch({
	executablePath: findChrome(),
	headless: false,
	args: ['--no-sandbox'],
});
const page = await browser.newPage({ deviceScaleFactor: 1 });
const jobs = [
	...[16, 32].map((size) => [small, size, icons]),
	...[48, 64, 96, 128, 256, 512].map((size) => [big, size, icons]),
];
for (const [svg, size, dir] of jobs) {
	const sized = svg.replace(/<svg([^>]*)>/, (m, attrs) =>
		`<svg${attrs.replace(/\s(width|height)="[^"]*"/g, '')} width="${size}" height="${size}">`,
	);
	await page.setViewportSize({ width: size, height: size });
	await page.setContent(`<html><body style="margin:0;background:transparent">${sized}</body></html>`);
	// Headless-ish Chromium under xvfb occasionally refuses a capture; try a few times.
	for (let attempt = 1; ; attempt++) {
		try {
			await page.screenshot({
				path: path.join(dir, `icon-${size}.png`),
				omitBackground: true,
				clip: { x: 0, y: 0, width: size, height: size },
			});
			break;
		} catch (e) {
			if (attempt >= 3) throw e;
			await page.waitForTimeout(300);
		}
	}
}
await browser.close();

console.log(
	`Updated the logo in ${path.relative(ext, icons)} and ${path.relative(ext, inline)}.`,
);
