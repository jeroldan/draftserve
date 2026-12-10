/**
 * @file options/index.ts
 * @brief The Settings page (markdown/archive/38-own-code-plan.md): its sections, in order, drawn into
 * #app and redrawn whenever one of them changes. "…in Settings" links scroll to their section
 * (settingsSection.ts). Each section's panel can be collapsed (ui/panels.ts).
 */
import '../ui/pages.css';
import { h, mount } from 'draftserve-page';
import { watchSettingsSection } from '../settingsSection';
import { setPanelOpen, startPanels } from '../ui/panels';
import { About } from './sections/about';
import { CheckLogSection } from './sections/checkLog';
import { Checking } from './sections/checking';
import { DesktopSection } from './sections/desktop';
import { ErrorsSection } from './sections/errors';
import { FlaggedSection } from './sections/flagged';
import { General } from './sections/general';
import { GrammarRulesSection } from './sections/grammarRules';
import { OtherCheckers } from './sections/otherCheckers';
import type { Section } from './sections/section';

const sections: Section[] = [
	new About(),
	new Checking(),
	new CheckLogSection(),
	new ErrorsSection(),
	new FlaggedSection(),
	new OtherCheckers(),
	new DesktopSection(),
	new General(),
	new GrammarRulesSection(),
];

try {
	const redraw = mount(document.getElementById('app')!, () =>
		h(
			'div',
			{ className: 'settings' },
			sections.map((s) => s.view()),
		),
	);
	startPanels(redraw);
	for (const s of sections) s.start(redraw);
	watchSettingsSection((id) => setPanelOpen(id, true));
} catch (e) {
	console.error("Draft§erve couldn't show Settings:", e);
}
