// Prompt rate uses tokens the provider had to process (input + cache write)
// over the time from request start to the first generated token. Cache reads
// are excluded. Generation rate uses output tokens, which already include
// reasoning, over the time after that first token.

export interface RateUsage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

export interface RateClock {
	now(): number;
	mono(): number;
}

export type RateScope = "last" | "session";

export interface RateMeter {
	begin(startedAtMs: number): void;
	noteFirstOutput(): void;
	noteUsage(usage: RateUsage): void;
	finish(durationMs: number | undefined, usage: RateUsage | undefined): void;
	reset(): void;
	statusText(scope?: RateScope): string | undefined;
	takeTranscriptLine(): string | undefined;
}

const FIRST_OUTPUT_EVENTS = new Set(["thinking_delta", "text_delta", "toolcall_start", "toolcall_delta"]);

interface RateSample {
	startedAtMs: number;
	seenAtMs: number;
	seenMono: number;
	firstTokenMono?: number;
	durationMs?: number;
	finished: boolean;
	usage?: RateUsage;
}

export function isFirstOutputEvent(type: string): boolean {
	return FIRST_OUTPUT_EVENTS.has(type);
}

export function readRateUsage(message: { usage?: unknown }): RateUsage | undefined {
	const usage = message.usage;
	if (!isRateUsage(usage)) return undefined;
	return usage;
}

export function readDurationMs(message: unknown): number | undefined {
	if (!message || typeof message !== "object" || !("durationMs" in message)) return undefined;
	const durationMs = message.durationMs;
	return typeof durationMs === "number" && Number.isFinite(durationMs) ? durationMs : undefined;
}

export function readStartedAtMs(message: { timestamp?: unknown }, fallback: number): number {
	return typeof message.timestamp === "number" && Number.isFinite(message.timestamp) ? message.timestamp : fallback;
}

export function promptTokenCount(usage: RateUsage): number {
	return Math.max(0, usage.input) + Math.max(0, usage.cacheWrite);
}

export function generationTokenCount(usage: RateUsage): number {
	return Math.max(0, usage.output);
}

export function tokensPerSecond(tokens: number, elapsedMs: number): number | undefined {
	if (!Number.isFinite(tokens) || !Number.isFinite(elapsedMs) || tokens <= 0 || elapsedMs < 1) return undefined;
	return (tokens * 1000) / elapsedMs;
}

export function formatTokensPerSecond(rate: number): string {
	if (!Number.isFinite(rate) || rate < 0) return "0";
	if (rate < 10) return rate.toFixed(1);
	return Math.round(rate).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatRateLine(label: "now" | "last" | "session", promptRate: number | undefined, generationRate: number | undefined, pending: { prompt: boolean; generation: boolean }): string | undefined {
	const parts: string[] = [label];
	if (promptRate !== undefined) parts.push(`in ${formatTokensPerSecond(promptRate)} tok/s`);
	else if (pending.prompt) parts.push("in ...");
	if (generationRate !== undefined) parts.push(`out ${formatTokensPerSecond(generationRate)} tok/s`);
	else if (pending.generation) parts.push("out ...");
	if (parts.length === 1) return label === "session" ? "session · no rates yet" : undefined;
	return parts.join(" · ");
}

export function formatTranscriptLine(promptRate: number | undefined, generationRate: number | undefined): string | undefined {
	const parts: string[] = [];
	if (promptRate !== undefined) parts.push(`in ${formatTokensPerSecond(promptRate)} tok/s`);
	if (generationRate !== undefined) parts.push(`out ${formatTokensPerSecond(generationRate)} tok/s`);
	return parts.length === 0 ? undefined : parts.join(" · ");
}

export function createRateMeter(clock: RateClock = { now: () => Date.now(), mono: () => performance.now() }): RateMeter {
	let sample: RateSample | undefined;
	let sessionTotals = emptyTotals();
	// Kept after the sample is replaced so the next reply does not blank the footer before its own numbers arrive.
	let lastFooter: string | undefined;
	let pendingTranscript: string | undefined;

	const elapsed = (current: RateSample, mono: number): number => {
		return Math.max(0, (current.seenAtMs - current.startedAtMs) + (mono - current.seenMono));
	};

	const windows = (current: RateSample, monoNow: number): { promptMs?: number; generationMs?: number } => {
		const measuredTotal = elapsed(current, monoNow);
		const totalMs = current.finished && current.durationMs !== undefined && current.durationMs + 50 >= measuredTotal
			? current.durationMs
			: measuredTotal;
		if (current.firstTokenMono === undefined) return {};
		const promptMs = elapsed(current, current.firstTokenMono);
		if (promptMs > totalMs) return { promptMs: totalMs };
		return { promptMs, generationMs: totalMs - promptMs };
	};

	const replyLine = (current: RateSample, monoNow: number): string | undefined => {
		const span = windows(current, monoNow);
		const usage = current.usage;
		if (!usage) return undefined;
		return formatTranscriptLine(
			tokensPerSecond(promptTokenCount(usage), span.promptMs ?? Number.NaN),
			tokensPerSecond(generationTokenCount(usage), span.generationMs ?? Number.NaN),
		);
	};

	return {
		begin(startedAtMs: number): void {
			const seenAtMs = clock.now();
			sample = {
				startedAtMs: Number.isFinite(startedAtMs) ? startedAtMs : seenAtMs,
				seenAtMs,
				seenMono: clock.mono(),
				finished: false,
			};
		},
		noteFirstOutput(): void {
			if (!sample || sample.finished || sample.firstTokenMono !== undefined) return;
			sample.firstTokenMono = clock.mono();
		},
		noteUsage(usage: RateUsage): void {
			if (!sample || sample.finished || !hasReportedTokens(usage)) return;
			sample.usage = usage;
		},
		finish(durationMs: number | undefined, usage: RateUsage | undefined): void {
			if (!sample || sample.finished) return;
			sample.finished = true;
			if (durationMs !== undefined && Number.isFinite(durationMs)) sample.durationMs = durationMs;
			if (usage && hasReportedTokens(usage)) sample.usage = usage;
			addMeasured(sessionTotals, sample.usage, windows(sample, clock.mono()));
			const line = replyLine(sample, clock.mono());
			pendingTranscript = line;
			if (line) lastFooter = `last · ${line}`;
		},
		reset(): void {
			sample = undefined;
			sessionTotals = emptyTotals();
			lastFooter = undefined;
			pendingTranscript = undefined;
		},
		takeTranscriptLine(): string | undefined {
			const line = pendingTranscript;
			pendingTranscript = undefined;
			return line;
		},
		statusText(scope: RateScope = "last"): string | undefined {
			if (scope === "session") {
				const totals = { ...sessionTotals };
				if (sample && !sample.finished) addMeasured(totals, sample.usage, windows(sample, clock.mono()));
				return formatRateLine("session", tokensPerSecond(totals.promptTokens, totals.promptMs), tokensPerSecond(totals.outputTokens, totals.generationMs), { prompt: false, generation: false });
			}
			if (sample && !sample.finished) {
				const line = replyLine(sample, clock.mono());
				if (line) return `now · ${line}`;
			}
			return lastFooter;
		},
	};
}

function isRateUsage(value: unknown): value is RateUsage {
	if (!value || typeof value !== "object") return false;
	const record = value as { input?: unknown; output?: unknown; cacheRead?: unknown; cacheWrite?: unknown };
	return isFiniteCount(record.input) && isFiniteCount(record.output) && isFiniteCount(record.cacheRead) && isFiniteCount(record.cacheWrite);
}

function isFiniteCount(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

function hasReportedTokens(usage: RateUsage): boolean {
	return usage.input > 0 || usage.output > 0 || usage.cacheRead > 0 || usage.cacheWrite > 0;
}

interface RateTotals {
	promptTokens: number;
	promptMs: number;
	outputTokens: number;
	generationMs: number;
}

function emptyTotals(): RateTotals {
	return { promptTokens: 0, promptMs: 0, outputTokens: 0, generationMs: 0 };
}

function addMeasured(totals: RateTotals, usage: RateUsage | undefined, span: { promptMs?: number; generationMs?: number }): void {
	if (!usage) return;
	const promptTokens = promptTokenCount(usage);
	const outputTokens = generationTokenCount(usage);
	if (span.promptMs !== undefined && span.promptMs >= 1 && promptTokens > 0) {
		totals.promptTokens += promptTokens;
		totals.promptMs += span.promptMs;
	}
	if (span.generationMs !== undefined && span.generationMs >= 1 && outputTokens > 0) {
		totals.outputTokens += outputTokens;
		totals.generationMs += span.generationMs;
	}
}
