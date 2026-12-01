import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveThinkingSteps, splitSummarySentences, summarizeThinkingText } from "../parse.js";
import { renderThinkingStepsLines } from "../render.js";
import type { ThinkingThemeLike } from "../types.js";

function stripAnsi(text: string): string {
	return text.replace(/\x1b\[[0-9;]*m/g, "");
}

function createPlainTheme(): ThinkingThemeLike {
	return {
		fg: (_color, text) => text,
		bold: (text) => text,
	};
}

describe("summarizer challenger regressions", () => {
	it("preserves explicit uncertainty instead of collapsing to a concrete action", () => {
		const summary = summarizeThinkingText(
			"Maybe parseDelta is dropping chunks. I should inspect parse.ts and compare the split logic around list continuations.",
		);
		assert.match(summary, /Checking whether/i);
		assert.match(summary, /parseDelta/i);
		assert.match(summary, /dropping chunks/i);
		assert.doesNotMatch(summary, /Inspect parse\.ts and compare the split logic around list continuations/i);
	});

	it("treats uncertain safer-plan wording as uncertainty instead of a committed plan change", () => {
		const steps = deriveThinkingSteps([
			{
				contentIndex: 0,
				text: "Maybe the safer plan is to keep the current parser and add a narrow fallback.",
			},
		]);
		const step = steps[0]!;

		assert.equal(step.summaryEvents?.[0]?.type, "uncertainty");
		assert.match(step.summary, /Maybe the safer plan/i);
	});

	it("selects the latest asserted result without assigning the earlier polarity to its title", () => {
		const cases = [
			["npm test failed with exit code 1, but npm test passed on retry.", "Npm test passed on retry.", "success"],
			["Tests passed. Tests failed on retry.", "Tests failed on retry.", "failure"],
			["Tests failed. Tests passed after a retry.", "Tests passed after a retry.", "success"],
			["Tests failed on Linux. Tests failed on Windows.", "Tests failed on Windows.", "failure"],
			["Maybe npm test failed before but npm test passed on retry.", "Npm test passed on retry.", "success"],
			["Build passed; lint failed with code 2.", "Lint failed with code 2.", "failure"],
			["Tests failed. Check whether tests passed on retry.", "Tests failed.", "failure"],
		] as const;
		for (const [text, expected, outcome] of cases) {
			const [step] = deriveThinkingSteps([{ contentIndex: 0, text }]);
			assert.equal(step?.summary, expected);
			assert.equal(step.hasExplicitFailure, outcome === "failure");
			assert.equal(step.hasExplicitSuccess, outcome === "success");
			assert.ok(step.summaryEvents!.length >= 2, "keep history in source order");
		}
	});

	it("retains conditions, negations, and question marks without assigning outcome flags", () => {
		for (const text of [
			"Unless the report is stale, npm test failed with exit code 1.",
			"The build is not blocked.", "The build isn't blocked.", "No errors in parse.ts.",
			"Build passed?", "Did the build succeed?", "Build failed\nunless the log is stale.",
			"If tests passed, but lint failed, check the log.",
		]) {
			const [step] = deriveThinkingSteps([{ contentIndex: 0, text }]);
			assert.equal(step?.summary, text.replace("\n", " "));
			assert.equal(step.hasExplicitFailure, false);
			assert.equal(step.hasExplicitSuccess, false);
			assert.notEqual(step.icon, "!");
		}
	});

	it("prefers a later explicit success over an earlier failure within one step", () => {
		const summary = summarizeThinkingText(
			"Build failed. I fixed the missing return type in summarizeThinkingText. npm run build passed.",
		);
		assert.match(summary, /Build passed|Npm run build passed/i);
		assert.doesNotMatch(summary, /build failed/i);
	});

	it("resolves a subjectless retry only against its adjacent named check", () => {
		const step = (text: string) => deriveThinkingSteps([{ contentIndex: 0, text }])[0]!;
		for (const [text, explicit] of [
			["Lint failed, but passed on retry.", "Lint failed, but Lint passed on retry."],
			["Unit tests failed; then succeeded on retry.", "Unit tests failed; then Unit tests succeeded on retry."],
			["npm run check:ui passed, but failed on rerun.", "npm run check:ui passed, but npm run check:ui failed on rerun."],
			["Build failed. Lint failed, but passed on retry.", "Build failed. Lint failed, but Lint passed on retry."],
		] as const) {
			const resolved = step(text), named = step(explicit);
			assert.equal(resolved.body, text);
			assert.equal(resolved.summary, named.summary);
			assert.deepEqual(resolved.summaryEvents, named.summaryEvents);
			assert.equal(resolved.hasExplicitFailure, named.hasExplicitFailure);
			assert.equal(resolved.hasExplicitSuccess, named.hasExplicitSuccess);
		}
		for (const text of [
			"Lint failed. Passed on retry.", "Build and lint failed, but passed on retry.",
			"Lint failed, but might have passed on retry.", "Lint failed, but passed on retry?",
			"Lint failed, but passed on retry if the report is accurate.",
		]) assert.equal(step(text).hasExplicitSuccess, false, text);
	});

	it("does not let an unrelated pass clear a failure within a step", () => {
		for (const [text, failed, passed] of [
			["Build failed. Lint passed.", "Build failed.", "Lint passed."],
			["Build failed and lint passed.", "Build failed.", "Lint passed."],
			["Unit tests failed. Integration tests passed.", "Unit tests failed.", "Integration tests passed."],
			["Build failed. Lint failed. Lint passed.", "Build failed.", "Lint passed."],
			["Tests failed on Linux. Tests passed on Windows.", "Tests failed on Linux.", "Tests passed on Windows."],
			["npm run check:ui failed; npm run check:api passed.", "Npm run check:ui failed.", "Npm run check:api passed."],
		] as const) {
			const [step] = deriveThinkingSteps([{ contentIndex: 0, text }]);
			assert.equal(step?.summary, failed + " " + passed);
			assert.equal(step.icon, "!");
			assert.equal(step.hasExplicitFailure, true);
			assert.ok(step.summary!.length <= 84);
		}
		const [recovered] = deriveThinkingSteps([{ contentIndex: 0, text: "Build failed. Lint passed. npm run build passed." }]);
		assert.equal(recovered?.hasExplicitFailure, false);
		assert.equal(recovered?.icon, "✓");
	});

	it("treats a mixed success-failure sentence as an explicit failure", () => {
		const summary = summarizeThinkingText(
			"npm run build passed after updating parse.ts, but npm test failed with exit code 1.",
		);
		assert.equal(summary, "Npm test failed with exit code 1.");
	});

	it("does not treat verification wording as an explicit success", () => {
		const summary = summarizeThinkingText(
			"Typecheck failed. I should verify whether npm test passed after the fix.",
		);
		assert.match(summary, /Typecheck failed/i);
		assert.doesNotMatch(summary, /Tests passed|Npm test passed/i);
	});

	it("does not treat uncertain failure wording as an explicit failure", () => {
		const summary = summarizeThinkingText(
			"I am not sure whether the test failed. I should inspect parse.ts next.",
		);
		assert.match(summary, /Checking whether|Inspect parse\.ts/i);
		assert.doesNotMatch(summary, /^I am not sure whether the test failed\.$/i);
	});

	it("does not invent or erase an error report by joining or compressing source clauses", () => {
		const step = (text: string) => deriveThinkingSteps([{ contentIndex: 0, text }])[0]!;
		const unrelated = step("The rounding error was small.\nStaff reported the result.");
		assert.equal(unrelated.hasExplicitFailure, false);
		assert.doesNotMatch(unrelated.summary, /error.*reported/);
		const outcome = step("The rounding error: missing precision.");
		assert.equal(outcome.hasExplicitFailure, true);
		assert.equal(outcome.summary, "The rounding error: missing precision.");
	});

	it("distinguishes a glossary of error terms from a reported error", () => {
		const glossary = Array.from({ length: 1800 }, (_, i) => `stage ${i} rounding error`).join(", ");
		for (const [text, expected] of [
			[glossary + ".", false], [glossary + " was reported.", true],
			["The report shows a discussion of rounding error.", false],
			["An error with the precision setting was reported.", true],
		] as const) {
			assert.equal(deriveThinkingSteps([{ contentIndex: 0, text }])[0]?.hasExplicitFailure, expected);
		}
	});

	it("does not treat noun pass wording as an explicit success", () => {
		const summary = summarizeThinkingText(
			"On the first pass, inspect parse.ts and render.ts before editing.",
		);
		assert.match(summary, /Inspect parse\.ts and render\.ts|parse\.ts/i);
		assert.doesNotMatch(summary, /passed|succeeded/i);
	});

	it("keeps unfinished call text intact without treating it as a complete symbol", () => {
		const body = "call(".repeat(16384);
		const [step] = deriveThinkingSteps([{ contentIndex: 0, text: body }]);
		assert.equal(step?.body, body);
		assert.ok(step?.summary);
		assert.doesNotMatch(step!.summary, /call\(\)/);
	});

	it("does not promote a wrapped conditional to a confirmed failure", () => {
		const [wrapped] = deriveThinkingSteps([{ contentIndex: 0, text: "Build failed\nif the log is accurate." }]);
		const [single] = deriveThinkingSteps([{ contentIndex: 0, text: "Build failed if the log is accurate." }]);
		assert.equal(wrapped?.hasExplicitFailure, false);
		assert.equal(wrapped?.summary, single?.summary);
	});

	it("retains unpunctuated lines, including outcomes before the final sentence", () => {
		const longLine = "inspect result ".repeat(3200).trimEnd();
		assert.deepEqual(splitSummarySentences(longLine + "\nBuild failed\nInspect src/file.ts."), [longLine, "Build failed", "Inspect src/file.ts."]);
		const [step] = deriveThinkingSteps([{ contentIndex: 0, text: "Build failed\nInspect src/file.ts." }]);
		assert.ok(step?.hasExplicitFailure);
	});

	it("keeps thousands of path-bearing sentences intact without placeholder collisions", () => {
		const sentences = Array.from({ length: 4000 }, (_, i) => `Inspect src/file_${i}.test.ts.`);
		sentences.unshift("Keep __PI_THINKING_PATH_0__ literal!");
		assert.deepEqual(splitSummarySentences(sentences.join(" ")), sentences);
	});

	it("preserves underscore-heavy file paths during summary compression", () => {
		const summary = summarizeThinkingText(
			"Read prompts/pi_thinking_steps_summarizer_improvement_prompt.md before editing parse.ts.",
		);
		assert.match(summary, /pi_thinking_steps_summarizer_improvement_prompt\.md/i);
		assert.doesNotMatch(summary, /pithinkingstepssummarizerimprovementprompt/i);
	});
});


	it("preserves command-plus-path intent in focused path-safe summaries", () => {
		const summary = summarizeThinkingText(
			"The next check is node --test test/thinking-steps.test.ts after I inspect renderThinkingStepsLines() in render.ts.",
		);
		assert.match(summary, /node --test/i);
		assert.match(summary, /test\/thinking-steps\.test\.ts/i);
		assert.doesNotMatch(summary, /^Inspect test\/thinking-steps\.test\.ts and render\.ts/i);
	});

describe("unchanged semantic-quality regressions", () => {
	it("dedupes repeated inspection chatter into one concrete action", () => {
		const summary = summarizeThinkingText(
			"I need to inspect the file. I need to inspect the file more closely. I should inspect the file again before deciding.",
		);
		assert.match(summary, /Inspect the file again before deciding/i);
		assert.doesNotMatch(summary, /Inspect the file, inspect the file more closely/i);
	});
	it("keeps compare-before-editing intent instead of collapsing to file-only focus", () => {
		const summary = summarizeThinkingText(
			"Before editing render.ts, I want to compare the current collapsed selection path with summary mode so I do not regress either one.",
		);
		assert.match(summary, /\bcompare\b/i);
		assert.match(summary, /render\.ts/i);
		assert.match(summary, /selection path/i);
		assert.match(summary, /\bbefore\b/i);
		assert.match(summary, /\bediting\b/i);
		assert.doesNotMatch(summary, /^Inspect render\.ts\.?$/i);
		assert.doesNotMatch(summary, /^Before editing render\.ts, I want to compare/i);
	});

	it("handles paraphrased compare-before-editing intent without falling back to a literal setup clause", () => {
		const summary = summarizeThinkingText(
			"Before touching render.ts, I need to compare its collapsed selection path with summary mode so I do not break either view.",
		);
		assert.match(summary, /\bcompare\b/i);
		assert.match(summary, /render\.ts/i);
		assert.match(summary, /selection path/i);
		assert.match(summary, /\bbefore\b/i);
		assert.match(summary, /\bediting\b|\btouching\b/i);
		assert.doesNotMatch(summary, /^Before touching render\.ts/i);
	});

	it("compacts pure file focus into concise inspect phrasing", () => {
		const summary = summarizeThinkingText(
			"I am inspecting parse.ts and render.ts side by side to see where collapsed mode selection should move.",
		);
		assert.match(summary, /Inspect parse\.ts and render\.ts/i);
		assert.doesNotMatch(summary, /I am inspecting parse\.ts and render\.ts side by side/i);
	});

	it("preserves multiple symbol names in concise focus summaries", () => {
		const summary = summarizeThinkingText(
			"I am reading parse.ts summarizeThinkingText() and deriveThinkingSteps() to see where event extraction belongs.",
		);
		assert.match(summary, /summarizeThinkingText\(\)/i);
		assert.match(summary, /deriveThinkingSteps\(\)/i);
		assert.doesNotMatch(summary, /I am reading parse\.ts summarizeThinkingText/i);
	});

	it("treats observational instead-of prose as focus rather than plan change", () => {
		const summary = summarizeThinkingText(
			"I am tracing renderThinkingStepsLines() and pickCollapsedStep() because collapsed mode currently prefers the last step instead of the most important state.",
		);
		assert.match(summary, /renderThinkingStepsLines\(\)|pickCollapsedStep\(\)/i);
		assert.doesNotMatch(summary, /currently prefers the last step instead of the most important state/i);
	});

	it("preserves deferred judgment in the theme-export drift hypothesis", () => {
		const summary = summarizeThinkingText(
			"It looks like the compatibility issue might be coming from the theme export shape rather than the renderer logic itself. I need to inspect internal-patch.ts and compare the current Pi theme module before I call this a drift.",
		);
		assert.match(summary, /internal-patch\.ts/i);
		assert.match(summary, /drift/i);
		assert.doesNotMatch(summary, /Checking whether I need to inspect/i);
	});

	it("keeps explicit intent framing for run-tests-next planning", () => {
		const summary = summarizeThinkingText(
			"I should run npm test next after I clean up the summary selection logic.",
		);
		assert.match(summary, /run npm test/i);
		assert.match(summary, /next/i);
		assert.doesNotMatch(summary, /^Run npm test next after I clean up the summary selection logic\.?$/i);
	});

	it("renders explicit decisions without first-person framing", () => {
		const summary = summarizeThinkingText(
			"I decided to keep the existing logical step splitting and only replace the ranking path.",
		);
		assert.match(summary, /\bDecided to\b/i);
		assert.match(summary, /existing logical step splitting/i);
		assert.match(summary, /replace the ranking(?: path)?/i);
		assert.doesNotMatch(summary, /^I decided to keep/i);
	});

	it("renders build success with concise build-specific wording", () => {
		const summary = summarizeThinkingText(
			"npm run build passed once the DerivedThinkingStep typing was updated.",
		);
		assert.match(summary, /\bBuild passed\b/i);
		assert.match(summary, /updat(?:ing|ed)/i);
		assert.match(summary, /DerivedThinkingStep typing/i);
		assert.doesNotMatch(summary, /^Npm run build passed once/i);
	});

	it("renders the expanded-mode preservation decision with its scope boundary", () => {
		const summary = summarizeThinkingText(
			"I decided to preserve expanded mode behavior and limit the algorithmic changes to collapsed and summary selection.",
		);
		assert.match(summary, /expanded mode/i);
		assert.match(summary, /collapsed and summary selection|collapsed\/summary selection/i);
		assert.doesNotMatch(summary, /^I decided to preserve expanded mode behavior/i);
	});

	it("renders instead-of plan changes with explicit plan-change framing", () => {
		const summary = summarizeThinkingText(
			"Instead of rewriting the whole summarizer, I will refactor the existing scorer and add a fallback chooser.",
		);
		assert.match(summary, /\bplan\b/i);
		assert.match(summary, /refactor/i);
		assert.match(summary, /existing scorer/i);
		assert.match(summary, /fallback chooser/i);
		assert.doesNotMatch(summary, /^Instead of rewriting the whole summarizer/i);
	});

	it("renders the hybrid baseline-plus-challenger plan without dropping the event-aware challenger qualifier", () => {
		const summary = summarizeThinkingText(
			"The safer plan is to keep the current summarizer as the baseline, add an event-aware challenger, and only choose the challenger when it is clearly better.",
		);
		assert.match(summary, /current summarizer.*baseline|baseline.*current summarizer/i);
		assert.match(summary, /event-aware challenger/i);
		assert.match(summary, /better/i);
		assert.doesNotMatch(summary, /^The safer plan is to keep the current summarizer as the baseline/i);
	});

	it("handles paraphrased hybrid baseline-plus-challenger plans with the same chooser semantics", () => {
		const summary = summarizeThinkingText(
			"The safer route is to keep the current summarizer as the baseline, add an event-aware challenger, and only pick it when the challenger is clearly better.",
		);
		assert.match(summary, /current summarizer.*baseline|baseline.*current summarizer/i);
		assert.match(summary, /event-aware challenger/i);
		assert.match(summary, /better/i);
		assert.doesNotMatch(summary, /^The safer route is to keep the current summarizer as the baseline/i);
	});

	it("handles safer-approach hybrid plans without relying on exact safer-plan wording", () => {
		const summary = summarizeThinkingText(
			"The safer approach is to keep the current summarizer as baseline, add an event-aware challenger, and only use it when that challenger clearly wins.",
		);
		assert.match(summary, /current summarizer.*baseline|baseline.*current summarizer/i);
		assert.match(summary, /event-aware challenger/i);
		assert.match(summary, /better|wins/i);
		assert.doesNotMatch(summary, /^The safer approach is to keep the current summarizer as baseline/i);
	});

	it("handles lower-risk hybrid plans without relying on safer wording", () => {
		const steps = deriveThinkingSteps([
			{
				contentIndex: 0,
				text: "The lower-risk path is to keep the current summarizer as baseline, add an event-aware challenger, and only use it when that challenger clearly wins.",
			},
		]);
		const step = steps[0]!;

		assert.match(step.summary, /Plan:/i);
		assert.match(step.summary, /keep current summarizer baseline/i);
		assert.match(step.summary, /add event-aware challenger/i);
		assert.match(step.summary, /use when better/i);
		assert.equal(step.summaryEvents?.[0]?.type, "plan_change");
		assert.match(step.challengerSummary ?? "", /event-aware challenger/i);
	});
	it("renders npm test failures with concise command-specific wording", () => {
		const summary = summarizeThinkingText(
			"npm test failed with exit code 1 while validating the summarizer changes.",
		);
		assert.match(summary, /Npm test failed with exit code 1/i);
		assert.doesNotMatch(summary, /while validating the summarizer changes/i);
	});

	it("renders typecheck failures with concise code-and-file wording", () => {
		const summary = summarizeThinkingText(
			"Typecheck failed with TS2322 in parse.ts after the summary scoring change.",
		);
		assert.match(summary, /Typecheck failed with TS2322 in parse\.ts/i);
		assert.doesNotMatch(summary, /after the summary scoring change/i);
	});

	it("renders compare-before-editing intent with concise compare wording", () => {
		const summary = summarizeThinkingText(
			"Before editing render.ts, I want to compare the current collapsed selection path with summary mode so I do not regress either one.",
		);
		assert.match(summary, /\bcompare\b/i);
		assert.match(summary, /render\.ts/i);
		assert.match(summary, /selection path/i);
		assert.match(summary, /\bbefore\b/i);
		assert.match(summary, /\bediting\b/i);
		assert.doesNotMatch(summary, /^Before editing render\.ts, I want to compare/i);
	});
});
describe("collapsed selection priority", () => {
	const theme = createPlainTheme();

	it("keeps an earlier explicit failure visible over a later generic inspection step", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "npm test failed with exit code 1." },
			{ contentIndex: 1, text: "Inspect parse.ts and render.ts to find the regression." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "collapsed",
			steps,
			isActive: false,
			nowMs: 0,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /Npm test failed with exit code 1/i);
		assert.doesNotMatch(joined, /Inspect parse\.ts and render\.ts to find the regression/i);
	});

	it("replaces an earlier failure with a later explicit success in collapsed mode", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "Typecheck failed with TS2322 in parse.ts." },
			{ contentIndex: 1, text: "npm run build passed after updating the type." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "collapsed",
			steps,
			isActive: false,
			nowMs: 0,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /Build passed after updating type|Npm run build passed after updating the type/i);
		assert.doesNotMatch(joined, /Typecheck failed with TS2322 in parse\.ts/i);
	});

	it("returns to the newest failure after an intervening success", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "npm test failed with exit code 1." },
			{ contentIndex: 1, text: "npm run build passed after updating the type." },
			{ contentIndex: 2, text: "Typecheck failed with TS2322 in render.ts." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "collapsed",
			steps,
			isActive: false,
			nowMs: 0,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /Typecheck failed with TS2322 in render\.ts/i);
		assert.doesNotMatch(joined, /Build passed after updating type|Npm run build passed after updating the type/i);
	});
});

describe("failure and blocker icon semantics", () => {
	const theme = createPlainTheme();

	it("renders explicit failures with the error icon", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "npm test failed with exit code 1." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "collapsed",
			steps,
			isActive: false,
			nowMs: 0,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /! Npm test failed with exit code 1/i);
	});

	it("renders explicit blockers with the error icon", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "Project reindex is locked by another operation, so I cannot refresh the Larra index yet." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "collapsed",
			steps,
			isActive: false,
			nowMs: 0,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /! Project reindex is locked by another operation/i);
	});
});
describe("summary mode top-N selection", () => {
	const theme = createPlainTheme();

	it("keeps the earlier cutoff tie but treats the index bonus as part of the score", () => {
		const [base] = deriveThinkingSteps([{ contentIndex: 0, text: "Inspect." }]);
		for (const end of [100, 101]) {
			const steps = Array.from({ length: end + 1 }, (_, i) => ({
				...base!, id: String(i), summary: "Row " + i, summaryEvents: [],
				collapsedPriority: i === 0 ? 1 : i === end ? 0 : i <= 4 ? 20 : -20,
			}));
			const lines = renderThinkingStepsLines(theme, 120, { mode: "summary", steps, isActive: false });
			assert.deepEqual(lines.slice(1).map(line => Number(/Row (\d+)/.exec(line)?.[1])), end === 100 ? [0,1,2,3,4] : [1,2,3,4,101]);
		}
	});

	it("keeps high-priority failure and decision steps while dropping some low-value focus churn", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "Inspect alpha.ts for context." },
			{ contentIndex: 1, text: "Inspect beta.ts for context." },
			{ contentIndex: 2, text: "npm test failed with exit code 1." },
			{ contentIndex: 3, text: "Inspect gamma.ts for context." },
			{ contentIndex: 4, text: "I decided to keep the existing logical step splitting and only replace the ranking path." },
			{ contentIndex: 5, text: "Inspect delta.ts for context." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "summary",
			steps,
			isActive: false,
		});

		const joined = stripAnsi(lines.join("\n"));
		const stepLines = lines.filter((line) => /^(├─|└─)/.test(stripAnsi(line)));
		assert.equal(stepLines.length, 5);
		assert.match(joined, /Npm test failed with exit code 1/i);
		assert.match(joined, /Decided to keep the existing logical step splitting/i);
		assert.doesNotMatch(joined, /Inspect alpha\.ts for context/i);
	});

	it("keeps the active step visible when more than five summary steps exist", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "Inspect alpha.ts for context." },
			{ contentIndex: 1, text: "Inspect beta.ts for context." },
			{ contentIndex: 2, text: "Inspect gamma.ts for context." },
			{ contentIndex: 3, text: "Inspect delta.ts for context." },
			{ contentIndex: 4, text: "Inspect epsilon.ts for context." },
			{ contentIndex: 5, text: "Inspect zeta.ts for context." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "summary",
			steps,
			activeStepId: steps[0]?.id,
			isActive: false,
		});

		const joined = stripAnsi(lines.join("\n"));
		const stepLines = lines.filter((line) => /^(├─|└─)/.test(stripAnsi(line)));
		assert.equal(stepLines.length, 5);
		assert.match(joined, /Inspect alpha\.ts for context/i);
		assert.doesNotMatch(joined, /Inspect beta\.ts for context/i);
	});

	it("restores chronological order after selecting the strongest summary steps", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "Inspect alpha.ts for context." },
			{ contentIndex: 1, text: "I decided to preserve expanded mode behavior and limit changes to collapsed and summary selection." },
			{ contentIndex: 2, text: "Inspect beta.ts for context." },
			{ contentIndex: 3, text: "Typecheck failed with TS2322 in parse.ts." },
			{ contentIndex: 4, text: "Inspect gamma.ts for context." },
			{ contentIndex: 5, text: "npm run build passed after updating the type." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "summary",
			steps,
			isActive: false,
		});

		const joined = stripAnsi(lines.join("\n"));
		const decisionIndex = joined.indexOf("Decided to preserve expanded mode behavior");
		const failureIndex = joined.indexOf("Typecheck failed with TS2322 in parse.ts");
		const successIndex = Math.max(
			joined.indexOf("Build passed after updating type"),
			joined.indexOf("Npm run build passed after updating the type"),
		);
		assert.ok(decisionIndex !== -1 && failureIndex !== -1 && successIndex !== -1);
		assert.ok(decisionIndex < failureIndex);
		assert.ok(failureIndex < successIndex);
	});

	it("prefers the newest failure over a stale success after an earlier failure", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "Inspect alpha.ts for context." },
			{ contentIndex: 1, text: "npm test failed with exit code 1." },
			{ contentIndex: 2, text: "npm run build passed after updating the type." },
			{ contentIndex: 3, text: "Inspect beta.ts for context." },
			{ contentIndex: 4, text: "Typecheck failed with TS2322 in render.ts." },
			{ contentIndex: 5, text: "I decided to keep the renderer priority ordering." },
		]);

		const lines = renderThinkingStepsLines(theme, 120, {
			mode: "summary",
			steps,
			isActive: false,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /Typecheck failed with TS2322 in render\.ts/i);
		assert.doesNotMatch(joined, /Build passed after updating type|Npm run build passed after updating the type/i);
	});
});

describe("visible path fidelity", () => {
	const theme = createPlainTheme();

	it("preserves underscore-heavy prompt paths in collapsed rendering", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "I am reading README.md and prompts/pi_thinking_steps_summarizer_improvement_prompt.md to align the evaluation corpus language with the implementation goals." },
		]);

		const lines = renderThinkingStepsLines(theme, 200, {
			mode: "collapsed",
			steps,
			isActive: false,
			nowMs: 0,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /pi_thinking_steps_summarizer_improvement_prompt\.md/i);
		assert.doesNotMatch(joined, /pi thinking steps summarizer improvement_prompt/i);
		assert.doesNotMatch(joined, /pithinkingstepssummarizerimprovementprompt/i);
	});

	it("preserves underscore-heavy prompt paths in summary rendering", () => {
		const steps = deriveThinkingSteps([
			{ contentIndex: 0, text: "I am reading README.md and prompts/pi_thinking_steps_summarizer_improvement_prompt.md to align the evaluation corpus language with the implementation goals." },
		]);

		const lines = renderThinkingStepsLines(theme, 240, {
			mode: "summary",
			steps,
			isActive: false,
		});

		const joined = stripAnsi(lines.join("\n"));
		assert.match(joined, /pi_thinking_steps_summarizer_improvement_prompt\.md/i);
		assert.doesNotMatch(joined, /pi thinking steps summarizer improvement_prompt/i);
		assert.doesNotMatch(joined, /pithinkingstepssummarizerimprovementprompt/i);
	});
});
