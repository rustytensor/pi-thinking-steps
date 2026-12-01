// Run from the checkout: node --import tsx scripts/bench-summary.mjs [older-package-dir]
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { summarizeThinkingText } from "../parse.ts";

const versions = [];
if (process.argv[2]) {
	const url = pathToFileURL(resolve(process.argv[2], "parse.ts"));
	versions.push(["previous", (await import(url.href)).summarizeThinkingText]);
}
versions.push(["checkout", summarizeThinkingText]);
const corpus = n => Array.from({ length: n }, (_, i) =>
	`Inspect src/file_${i}.ts carefully before modifying the current setting for stage ${i}.`).join(" ");
const clock = process.threadCpuUsage ?? process.cpuUsage;
for (const [label, inputs, iterations] of [
	["short", ["Inspect the renderer.", "Verify the refresh path after mode changes.", "The next step is to check the log."], 500],
	["one eligible of 80", [Array.from({ length: 79 }, (_, i) => `The setting for stage ${i} remains unchanged.`).join(" ") + " Inspect dispatch.ts."], 6],
	["80 sentences", [corpus(80)], 4], ["600 sentences", [corpus(600)], 2],
]) {
	const samples = new Map(versions.map(([version]) => [version, []]));
	for (let round = 0; round < 14; round++) {
		for (const [version, summarize] of round % 2 ? [...versions].reverse() : versions) {
			const start = clock();
			for (let i = 0; i < iterations; i++) summarize(inputs[i % inputs.length]);
			const { user, system } = clock(start);
			if (round >= 4) samples.get(version).push((user + system) / 1000 / iterations);
		}
	}
	for (const [version, times] of samples) {
		times.sort((a, b) => a - b);
		console.log(`${label}, ${version}: ${((times[4] + times[5]) / 2).toFixed(3)} median CPU ms/summary`);
	}
}
