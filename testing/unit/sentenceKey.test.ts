/**
 * @file sentenceKey.test.ts
 * @brief Checks how Draft§erve decides when a sentence goes to the AI and when a saved answer is
 * reused (markdown/archive/26-fact-finding-plan.md, step 9): `planChecks` and the queue in `aiStage.ts`, as they
 * behave today. When the design changes, these tests change with it.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { planChecks, type ProofreadBody } from '../../extension/packages/engine/src/request';
import { AiStage } from '../../extension/packages/plugin/src/ai/aiStage';

/**
 * @brief The planned check for one sentence of a text.
 * @param text The whole text.
 * @param sentence The sentence wanted.
 * @return Its planned check, or undefined when the sentence isn't planned.
 */
function planFor(text: string, sentence: string) {
	return planChecks(text, [], new Set(), []).find((c) => c.sentence.text === sentence);
}

/**
 * @brief A cloud AI stage whose answers come from a made-up AI that finds nothing.
 * @return The stage, and the requests it has sent.
 */
function stageWithMadeUpAi() {
	const sent: ProofreadBody[] = [];
	const log = { enabled: false } as ConstructorParameters<typeof AiStage>[0];
	const stage = new AiStage(log, {
		shared: new AiStage(log),
		transport: {
			send: async (body) => {
				sent.push(body);
				return { kind: 'ok', lints: [], data: {} };
			},
			health: async () => ({ kind: 'ok', data: {} }),
		},
	});
	return { stage, sent };
}

/**
 * @brief Lets the made-up AI's answers arrive and be saved.
 */
async function answersArrive() {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('The sentence key', () => {
	test('changes when the sentence is edited', () => {
		const before = planFor('The dog runs fast.', 'The dog runs fast.');
		const after = planFor('The dog ran fast.', 'The dog ran fast.');
		expect(before?.key).toBeDefined();
		expect(after?.key).not.toBe(before?.key);
	});

	test("doesn't change when a different sentence is edited", () => {
		const before = planFor('The dog runs fast. The cat sleeps all day.', 'The dog runs fast.');
		const after = planFor('The dog runs fast. The cat naps all day.', 'The dog runs fast.');
		expect(after?.key).toBe(before?.key);
	});

	test("doesn't change with the sentences before and after it, which are still sent", () => {
		const middle = 'The cat sleeps all day.';
		const one = planFor(`The dog runs fast. ${middle} The bird sings well.`, middle);
		const two = planFor(`A fish swims here. ${middle} A frog hops there.`, middle);
		expect(two?.key).toBe(one?.key);
		expect([one?.body.before, one?.body.after]).toEqual(['The dog runs fast.', 'The bird sings well.']);
		expect([two?.body.before, two?.body.after]).toEqual(['A fish swims here.', 'A frog hops there.']);
	});
});

describe('The neighbors sent with a sentence', () => {
	test('the first sentence goes with an empty sentence before it', () => {
		const first = planFor('The dog runs fast. The cat sleeps all day.', 'The dog runs fast.');
		expect([first?.body.before, first?.body.after]).toEqual(['', 'The cat sleeps all day.']);
	});

	test('the last sentence goes with an empty sentence after it', () => {
		const last = planFor('The dog runs fast. The cat sleeps all day.', 'The cat sleeps all day.');
		expect([last?.body.before, last?.body.after]).toEqual(['The dog runs fast.', '']);
	});

	test('a sentence alone goes with both empty', () => {
		const alone = planFor('The dog runs fast.', 'The dog runs fast.');
		expect([alone?.body.before, alone?.body.after]).toEqual(['', '']);
	});
});

describe('The queue', () => {
	beforeEach(() => {
		// The stage only reports problems through chrome.storage; nothing here needs a real browser.
		vi.stubGlobal('chrome', {
			storage: { local: { get: async () => ({}), set: async () => {} } },
			tabs: { query: async () => [], sendMessage: async () => {} },
			runtime: { lastError: undefined },
		});
	});

	test('an unfinished sentence is never sent', async () => {
		const { stage, sent } = stageWithMadeUpAi();
		stage.collect('The dog runs very fast and then', []);
		await answersArrive();
		expect(sent).toEqual([]);
	});

	test('an unfinished last sentence stays back while the finished one before it is sent', async () => {
		const { stage, sent } = stageWithMadeUpAi();
		stage.collect('The dog runs fast. The cat sleeps all', []);
		await answersArrive();
		expect(sent.map((b) => b.text)).toEqual(['The dog runs fast.']);
	});

	test('a finished last sentence is sent right away', () => {
		const { stage, sent } = stageWithMadeUpAi();
		stage.collect('The dog runs fast.', []);
		// No waiting: nothing has been awaited since collect() was called.
		expect(sent.map((b) => b.text)).toEqual(['The dog runs fast.']);
	});

	test('a saved answer is reused, so the same sentence is not sent twice', async () => {
		const { stage, sent } = stageWithMadeUpAi();
		stage.collect('The dog runs fast.', []);
		await answersArrive();
		stage.collect('The dog runs fast.', []);
		await answersArrive();
		expect(sent).toHaveLength(1);
	});

	test('editing one sentence sends only that sentence again', async () => {
		const { stage, sent } = stageWithMadeUpAi();
		stage.collect('The dog runs fast. The cat sleeps all day.', []);
		await answersArrive();
		sent.length = 0;
		stage.collect('The dog runs fast. The cat naps all day.', []);
		await answersArrive();
		expect(sent.map((b) => b.text)).toEqual(['The cat naps all day.']);
	});
});
