import type { Component } from "@earendil-works/pi-tui";
import { hyperlink, Text, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { inlineSegments, type InlineSegment } from "./inline.js";
import { deriveThinkingSteps } from "./parse.js";
import { getActiveThinkingState, getCurrentThinkingScopeKey, getThinkingStepsMode } from "./state.js";
import type { DerivedThinkingStep, ThinkingExportAttachment, ThinkingSemanticRole, ThinkingSourceBlock, ThinkingThemeLike } from "./types.js";

export function renderThinkingExportFiles(data: unknown, theme: ThinkingThemeLike): Component {
	const invalid = () => new Text(theme.fg("error", "Thinking review: invalid attachment metadata"), 0, 0);
	if (!data || typeof data !== "object") return invalid();
	const candidate = data as Partial<ThinkingExportAttachment>;
	if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.files) || candidate.files.length < 1 || candidate.files.length > 2) return invalid();
	if (candidate.scope !== undefined && candidate.scope !== "current-branch" && candidate.scope !== "all-recorded-branches") return invalid();
	if (candidate.content !== undefined && candidate.content !== "thinking-only" && candidate.content !== "conversation") return invalid();
	if (candidate.automatic !== undefined && typeof candidate.automatic !== "boolean") return invalid();
	const scope = candidate.scope === "current-branch" ? "current branch" : "all recorded branches";
	const lines = [theme.fg("accent", `Thinking review · ${candidate.automatic ? "automatic snapshot (subject to retention)" : "saved snapshot"} · ${scope}${candidate.content === "thinking-only" ? " · thinking only" : ""}`)];
	for (const file of candidate.files) {
		if (!file || (file.format !== "json" && file.format !== "markdown") || typeof file.path !== "string" || !isAbsolute(file.path)) return invalid();
		const url = pathToFileURL(file.path).href;
		lines.push(`${file.format.toUpperCase()}: ${hyperlink(url, url)}`);
	}
	return new Text(lines.join("\n"), 0, 0);
}

const RATE_PART = "\\d{1,3}(?:,\\d{3})*(?:\\.\\d)? tok/s";
const RATE_LINE = new RegExp(`^(?:in ${RATE_PART})(?: · out ${RATE_PART})?$|^(?:out ${RATE_PART})$`);

// Stored in the session and drawn again on reload, so only a rate line is accepted.
export function renderRateLine(data: unknown, theme: ThinkingThemeLike): Component | undefined {
	if (!data || typeof data !== "object") return undefined;
	const candidate = data as { schemaVersion?: unknown; text?: unknown };
	if (candidate.schemaVersion !== 1 || typeof candidate.text !== "string" || !RATE_LINE.test(candidate.text)) return undefined;
	return new Text(theme.fg("muted", candidate.text), 0, 0);
}

interface RenderOptions {
	mode: "collapsed" | "summary" | "expanded";
	steps: DerivedThinkingStep[];
	activeStepId?: string;
	isActive: boolean;
	isStreaming?: boolean;
	nowMs?: number;
}

function roleColor(role: ThinkingSemanticRole): string {
	switch (role) {
		case "verify":
			return "success";
		case "error":
			return "error";
		case "compare":
			return "warning";
		case "inspect":
		case "search":
			return "mdLink";
		case "write":
		case "plan":
			return "accent";
		default:
			return "muted";
	}
}

function pulseGlyph(theme: ThinkingThemeLike, nowMs: number): string {
	const frames = [
		theme.fg("dim", "·"),
		theme.fg("muted", "•"),
		theme.fg("accent", "•"),
		theme.fg("muted", "•"),
	];
	const frame = Math.floor(nowMs / 180) % frames.length;
	return frames[frame] ?? frames[0]!;
}



function sanitizeThinkingText(text: string): string {
	return text
		.replace(/\r\n?/g, "\n")
		.replace(/\u001b[\]PX^_][\s\S]*?(?:\u0007|\u001b\\|\u009c)/g, "")
		.replace(/[\u0090\u0098\u009d\u009e\u009f][\s\S]*?(?:\u0007|\u001b\\|\u009c)/g, "")
		.replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|[ -/]*[0-9@-~])/g, "")
		.replace(/\u009b[0-?]*[ -/]*[@-~]/g, "")
		.replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F]/g, "");
}

function parseThinkingInlineSegments(text: string): InlineSegment[] {
	return inlineSegments(sanitizeThinkingText(text));
}

function renderThinkingInlineSegment(theme: ThinkingThemeLike, segment: InlineSegment): string {
	if (segment.style === "bold") return theme.bold(theme.fg("thinkingText", segment.text));
	if (segment.style === "code") return theme.bold(theme.fg("accent", segment.text));
	return theme.fg("thinkingText", segment.text);
}

function stepHeader(theme: ThinkingThemeLike, step: DerivedThinkingStep, active: boolean, connector: string): string {
	const connectorColor = active ? "accent" : "muted";
	const icon = theme.fg(roleColor(step.role), step.icon);
	const renderedSummary = renderThinkingInlineMarkup(theme, step.summary);
	const summaryText = active ? theme.bold(renderedSummary) : renderedSummary;
	return `${theme.fg(connectorColor, connector)} ${icon} ${summaryText}`;
}

function wrapStepHeader(theme: ThinkingThemeLike, width: number, step: DerivedThinkingStep, active: boolean, connector: string, renderedTitle = renderThinkingInlineMarkup(theme, step.summary)): string[] {
	const connectorColor = active ? "accent" : "muted";
	const icon = theme.fg(roleColor(step.role), step.icon);
	const prefix = `${theme.fg(connectorColor, connector)} ${icon} `;
	const prefixWidth = visibleWidth(prefix);
	const showPrefix = width - prefixWidth >= 2;
	const continuationPrefix = showPrefix ? " ".repeat(prefixWidth) : "";
	const summaryText = active ? theme.bold(renderedTitle) : renderedTitle;
	const wrappedSummary = wrapTextWithAnsi(summaryText, Math.max(1, showPrefix ? width - prefixWidth : width));
	if (wrappedSummary.length === 0) {
		return [truncateToWidth(prefix, width, "")];
	}

	return wrappedSummary.map((line, index) =>
		truncateToWidth(`${index === 0 && showPrefix ? prefix : continuationPrefix}${line}`, width, ""),
	);
}

function pickCollapsedStep(steps: DerivedThinkingStep[], activeStepId?: string): DerivedThinkingStep | undefined {
	if (steps.length === 0) return undefined;
	if (activeStepId) {
		const active = steps.find((step) => step.id === activeStepId);
		if (active) return active;
	}

	let latestFailureIndex = -1;
	let latestSuccessAfterFailureIndex = -1;

	for (let index = 0; index < steps.length; index += 1) {
		const step = steps[index]!;
		if (step.hasExplicitFailure) {
			latestFailureIndex = index;
			latestSuccessAfterFailureIndex = -1;
		}
		if (latestFailureIndex !== -1 && step.hasExplicitSuccess && index > latestFailureIndex) {
			latestSuccessAfterFailureIndex = index;
		}
	}

	if (latestSuccessAfterFailureIndex !== -1) return steps[latestSuccessAfterFailureIndex];
	if (latestFailureIndex !== -1) return steps[latestFailureIndex];

	return [...steps]
		.sort((left, right) => (right.collapsedPriority ?? 0) - (left.collapsedPriority ?? 0) || right.blockIndex - left.blockIndex || right.stepIndex - left.stepIndex)[0];
}
function wrapCollapsedSummaryText(theme: ThinkingThemeLike, text: string, firstWidth: number, continuationWidth: number): string[] {
	const words = parseThinkingInlineSegments(text).flatMap((segment) =>
		segment.text
			.split(/\s+/)
			.filter(Boolean)
			.map((word) => renderThinkingInlineSegment(theme, { ...segment, text: word })),
	);
	if (words.length === 0) return [];

	const lines: string[] = [];
	let current = "";
	let currentWidth = Math.max(1, firstWidth);
	const continuationLineWidth = () => Math.max(1, continuationWidth);

	for (const word of words) {
		let pending = word;
		while (pending.length > 0) {
			const candidate = current ? `${current} ${pending}` : pending;
			if (visibleWidth(candidate) <= currentWidth) {
				current = candidate;
				pending = "";
				continue;
			}

			if (current) {
				lines.push(current);
				current = "";
				currentWidth = continuationLineWidth();
				continue;
			}

			const wrappedWord = wrapTextWithAnsi(pending, currentWidth);
			if (wrappedWord.length === 0) {
				pending = "";
				continue;
			}

			if (wrappedWord.length === 1) {
				current = wrappedWord[0] ?? "";
				pending = "";
				continue;
			}

			lines.push(...wrappedWord.slice(0, -1));
			pending = wrappedWord[wrappedWord.length - 1] ?? "";
			currentWidth = continuationLineWidth();
		}
	}

	if (current) lines.push(current);
	return lines;
}

function stripInlineFormattingMarkers(text: string): string {
	return text
		.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/(?<![\w/.-])\*(?!\*)(?=\S)([\s\S]*?\S)(?<!\*)\*(?![\w/.-])/g, "$1")
		.replace(/(?<![\w/.-])_(?!_)(?=\S)([\s\S]*?\S)(?<!_)_(?![\w/.-])/g, "$1");
}

function renderCollapsed(theme: ThinkingThemeLike, width: number, steps: DerivedThinkingStep[], activeStepId?: string, isActive = false, nowMs = Date.now()): string[] {
	const step = pickCollapsedStep(steps, activeStepId);
	if (!step) return [];

	const label = "Thinking";
	const icon = theme.fg(roleColor(step.role), step.icon);
	const activity = isActive ? pulseGlyph(theme, nowMs) : theme.fg("dim", "·");
	const activitySuffix = ` ${activity}`;
	const activityWidth = visibleWidth(activitySuffix);
	const prefix = `${theme.fg("muted", "│")} ${theme.fg("dim", label)} ${icon} `;
	const continuationPrefix = `${theme.fg("muted", "│")} ${" ".repeat(visibleWidth(`${label} ${step.icon} `))}`;
	// If the chrome leaves no room for a wide character, give the summary
	// the full row and put the activity marker on its own line.
	if (width - visibleWidth(prefix) - activityWidth < 2) {
		const text = renderThinkingInlineMarkup(theme, step.summary);
		return [...wrapTextWithAnsi(text, Math.max(1, width)), activity]
			.map(line => truncateToWidth(line, width, ""));
	}
	const summaryLines = wrapCollapsedSummaryText(
		theme,
		step.summary,
		Math.max(1, width - visibleWidth(prefix) - activityWidth),
		Math.max(1, width - visibleWidth(continuationPrefix) - activityWidth),
	);

	if (summaryLines.length <= 1) {
		return [truncateToWidth(`${prefix}${summaryLines[0] ?? renderThinkingInlineMarkup(theme, step.summary)}${activitySuffix}`, width, "")];
	}

	return summaryLines.map((line, index) => {
		if (index === 0) return truncateToWidth(`${prefix}${line}`, width, "");
		if (index === summaryLines.length - 1) return truncateToWidth(`${continuationPrefix}${line}${activitySuffix}`, width, "");
		return truncateToWidth(`${continuationPrefix}${line}`, width, "");
	});
}

function stepHasEventType(step: DerivedThinkingStep, type: string): boolean {
	return step.summaryEvents?.some((event) => event.type === type) ?? false;
}

function selectSummarySteps(steps: DerivedThinkingStep[], activeStepId?: string): DerivedThinkingStep[] {
	if (steps.length <= 5) return steps;

	const selected = new Set<number>();
	const activeIndex = activeStepId ? steps.findIndex((step) => step.id === activeStepId) : -1;
	let latestFailureIndex = -1;
	let latestSuccessAfterFailureIndex = -1;

	for (let index = 0; index < steps.length; index += 1) {
		const step = steps[index]!;
		if (step.hasExplicitFailure) {
			latestFailureIndex = index;
			latestSuccessAfterFailureIndex = -1;
		}
		if (latestFailureIndex !== -1 && step.hasExplicitSuccess && index > latestFailureIndex) {
			latestSuccessAfterFailureIndex = index;
		}
	}

	if (activeIndex !== -1) selected.add(activeIndex);
	if (latestFailureIndex !== -1) selected.add(latestFailureIndex);
	if (latestSuccessAfterFailureIndex !== -1) selected.add(latestSuccessAfterFailureIndex);

	const scoreEntry = (step: DerivedThinkingStep, index: number): number => {
		let score = step.collapsedPriority ?? 0;
		const isStaleSuccessBeforeLatestFailure = step.hasExplicitSuccess && latestFailureIndex !== -1 && index < latestFailureIndex;
		if (stepHasEventType(step, "decision") || stepHasEventType(step, "plan_change")) score += 80;
		if (step.hasExplicitFailure) score += 50;
		if (step.hasExplicitSuccess && !isStaleSuccessBeforeLatestFailure) score += 45;
		if (isStaleSuccessBeforeLatestFailure) score -= 200;
		if (stepHasEventType(step, "focus") && !stepHasEventType(step, "decision") && !stepHasEventType(step, "plan_change") && !step.hasExplicitFailure && !step.hasExplicitSuccess) score -= 15;
		return score + (index / 100);
	};

	const remaining = 5 - selected.size;
	const best: Array<{ index: number; score: number }> = [];
	for (let index = 0; index < steps.length; index++) {
		if (selected.has(index)) continue;
		const score = scoreEntry(steps[index]!, index);
		// Strict comparison keeps earlier entries ahead on equal scores.
		if (best.length === remaining && score <= best[remaining - 1]!.score) continue;
		let pos = best.length;
		while (pos > 0 && score > best[pos - 1]!.score) pos--;
		best.splice(pos, 0, { index, score });
		if (best.length > remaining) best.pop();
	}
	for (const entry of best) selected.add(entry.index);
	return [...selected].sort((a, b) => a - b).map(index => steps[index]!);
}

function renderSummary(theme: ThinkingThemeLike, width: number, steps: DerivedThinkingStep[], activeStepId?: string): string[] {
	const lines = [
		truncateToWidth(`${theme.fg("muted", "┆")} ${theme.fg("dim", "Thinking Steps · Summary")}`, width),
	];
	const visibleSteps = selectSummarySteps(steps, activeStepId);
	for (let index = 0; index < visibleSteps.length; index++) {
		const step = visibleSteps[index]!;
		const connector = index === visibleSteps.length - 1 ? "└─" : "├─";
		lines.push(...wrapStepHeader(theme, width, step, step.id === activeStepId, connector));
	}
	return lines;
}

function renderThinkingInlineMarkup(theme: ThinkingThemeLike, text: string): string {
	const sanitized = sanitizeThinkingText(text);
	const segments = parseThinkingInlineSegments(sanitized);
	if (segments.length === 0) return theme.fg("thinkingText", sanitized);
	return segments.map((segment) => renderThinkingInlineSegment(theme, segment)).join("");
}

function renderThinkingDisplayLine(theme: ThinkingThemeLike, text: string): string {
	const headingMatch = text.match(/^(\s{0,3})#{1,6}\s+(.+)$/);
	if (headingMatch) {
		const indent = headingMatch[1] ?? "";
		const content = headingMatch[2] ?? "";
		return `${indent}${theme.bold(renderThinkingInlineMarkup(theme, content))}`;
	}

	const listMatch = text.match(/^(\s*)([-*+]|\d+[.)]|[a-z][.)])\s+(.+)$/i);
	if (listMatch) {
		const indent = listMatch[1] ?? "";
		const marker = listMatch[2] ?? "";
		const content = listMatch[3] ?? "";
		const renderedMarker = /^[-*+]$/.test(marker) ? "•" : marker;
		return `${indent}${theme.fg("muted", renderedMarker)} ${renderThinkingInlineMarkup(theme, content)}`;
	}

	return renderThinkingInlineMarkup(theme, text);
}

function renderWrappedRawText(theme: ThinkingThemeLike, text: string, width: number, prefix: string): string[] {
	if (width <= visibleWidth(prefix)) prefix = "";
	const innerWidth = Math.max(1, width - visibleWidth(prefix));
	const sanitizedText = sanitizeThinkingText(text);
	const rawLines = sanitizedText.replace(/\t/g, "    " ).split("\n");
	const rendered: string[] = [];
	for (const rawLine of rawLines) {
		if (rawLine.trim().length === 0) {
			rendered.push(truncateToWidth(prefix, width, ""));
			continue;
		}
		const styled = renderThinkingDisplayLine(theme, rawLine);
		const wrapped = wrapTextWithAnsi(styled, innerWidth);
		for (const line of wrapped) {
			rendered.push(truncateToWidth(`${prefix}${line}`, width, ""));
		}
	}
	return rendered;
}

type ExpandedRowCache = WeakMap<DerivedThinkingStep, { width: number; last: boolean; active: boolean; rows: string[] }>;

function renderExpanded(theme: ThinkingThemeLike, width: number, steps: DerivedThinkingStep[], activeStepId?: string, cache?: ExpandedRowCache): string[] {
	const lines = [
		truncateToWidth(`${theme.fg("muted", "┆")} ${theme.fg("dim", "Thinking Steps · Expanded")}`, width),
	];

	for (let index = 0; index < steps.length; index++) {
		const step = steps[index]!;
		const last = index === steps.length - 1;
		const active = step.id === activeStepId;
		let entry = cache?.get(step);
		if (!entry || entry.width !== width || entry.last !== last || entry.active !== active) {
			// Expanded is a source view: its title is the first source line, not a
			// second, potentially paraphrased copy generated by the summarizer.
			const source = sanitizeThinkingText(step.body).trim() || step.summary;
			const newline = source.indexOf("\n");
			const title = newline < 0 ? source : source.slice(0, newline);
			const rows = wrapStepHeader(theme, width, step, active, last ? "└─" : "├─",
				renderThinkingDisplayLine(theme, title.replace(/\t/g, "    ")));
			const body = newline < 0 ? "" : source.slice(newline + 1);
			if (body) {
				const prefix = last ? "   " : `${theme.fg("muted", "│")}  `;
				for (const line of renderWrappedRawText(theme, body, width, prefix)) rows.push(line);
			}
			entry = { width, last, active, rows };
			cache?.set(step, entry);
		}
		for (const line of entry.rows) lines.push(line);
	}

	return lines;
}

export function renderThinkingStepsLines(theme: ThinkingThemeLike, width: number, options: RenderOptions, expandedRows?: ExpandedRowCache): string[] {
	if (options.steps.length === 0) {
		const status = options.isStreaming ? "Waiting for thinking content" : "No thinking content supplied";
		return wrapTextWithAnsi(theme.fg("dim", `Thinking · ${status}`), Math.max(1, width))
			.map((line) => truncateToWidth(line, width, ""));
	}
	if (options.mode === "collapsed") {
		return renderCollapsed(theme, width, options.steps, options.activeStepId, options.isActive, options.nowMs);
	}
	if (options.mode === "expanded") {
		return renderExpanded(theme, width, options.steps, options.activeStepId, expandedRows);
	}
	return renderSummary(theme, width, options.steps, options.activeStepId);
}

export class ThinkingStepsComponent implements Component {
	private analysis?: { blocks: ThinkingSourceBlock[]; steps: DerivedThinkingStep[] };
	private cacheKey?: string;
	private cachedLines?: string[];
	private expandedRows: ExpandedRowCache = new WeakMap();
	private readonly scopeKey: string;

	constructor(
		private readonly theme: ThinkingThemeLike,
		private readonly messageTimestamp: number,
		private blocks: ThinkingSourceBlock[],
		scopeKey?: string,
		private readonly outputPad = 0,
		private readonly isStreaming = false,
	) {
		this.scopeKey = scopeKey ?? getCurrentThinkingScopeKey();
	}

	matches(theme: ThinkingThemeLike, timestamp: number, scope: string, pad: number, streaming: boolean): boolean {
		return this.theme === theme && this.messageTimestamp === timestamp && this.scopeKey === scope
			&& this.outputPad === pad && this.isStreaming === streaming;
	}

	updateBlocks(blocks: ThinkingSourceBlock[]): void {
		if (this.blocks.length === blocks.length && this.blocks.every((block, index) => {
				const next = blocks[index]!;
				return block.contentIndex === next.contentIndex && block.redacted === next.redacted && block.text === next.text;
			})) return;
		this.blocks = blocks;
		this.cachedLines = undefined;
	}

	render(width: number): string[] {
		// Superseded streaming updates may never be painted.
		if (this.analysis?.blocks !== this.blocks) {
			this.analysis = { blocks: this.blocks, steps: deriveThinkingSteps(this.blocks, this.analysis) };
		}
		const { steps } = this.analysis;
		const mode = getThinkingStepsMode(this.scopeKey);
		const active = getActiveThinkingState(this.messageTimestamp, this.scopeKey);
		const activeStepId = active.active && active.contentIndex !== undefined
			? [...steps].reverse().find((step) => step.contentIndex === active.contentIndex)?.id
			: undefined;
		const shouldBypassCache = mode === "collapsed" && active.active;
		const nextCacheKey = `${width}:${mode}:${active.active ? 1 : 0}:${activeStepId ?? ""}`;
		if (!shouldBypassCache && this.cachedLines && this.cacheKey === nextCacheKey) {
			return this.cachedLines;
		}

		const padding = " ".repeat(this.outputPad);
		const innerLines = renderThinkingStepsLines(this.theme, Math.max(1, width - this.outputPad * 2), {
			mode,
			steps,
			activeStepId,
			isActive: active.active,
			isStreaming: this.isStreaming,
			nowMs: Date.now(),
		}, this.expandedRows);
		// Inner rows already fit the content width; do not measure every old row again.
		const lines = !padding ? innerLines : innerLines.map(line => {
			const padded = padding + line + padding;
			return width > 2 * this.outputPad ? padded : truncateToWidth(padded, width, "");
		});

		if (!shouldBypassCache) {
			this.cacheKey = nextCacheKey;
			this.cachedLines = lines;
		} else {
			this.cacheKey = undefined;
			this.cachedLines = undefined;
		}
		return lines;
	}

	invalidate(): void {
		this.expandedRows = new WeakMap();
		this.cacheKey = undefined;
		this.cachedLines = undefined;
	}
}
