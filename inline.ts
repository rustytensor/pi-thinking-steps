export interface InlineSegment {
	text: string;
	style: "plain" | "bold" | "code";
}

// A failed search for a closing delimiter rules out that delimiter for the
// rest of this string. Never rescan the suffix for every unfinished opener.
export function inlineSegments(text: string): InlineSegment[] {
	if (!/[*_`]/.test(text)) return [{ text, style: "plain" }];
	const open = /\*\*(?=\S)|__(?=\S)|`(?=[^`])|(?<![\w/.-])\*(?!\*)(?=\S)|(?<![\w/.-])_(?!_)(?=\S)/g;
	const close: Record<string, RegExp> = {
		"**": /(?<=\S)\*\*/g, "__": /(?<=\S)__/g, "`": /`/g,
		"*": /(?<=[^\s*])\*(?![\w/.*-])/g, "_": /(?<=[^\s_])_(?![\w/.-])/g,
	};
	const exhausted = new Set<string>();
	const segments: InlineSegment[] = [];
	let plainStart = 0;
	let opener: RegExpExecArray | null;
	while ((opener = open.exec(text)) !== null) {
		const marker = opener[0];
		if (exhausted.has(marker)) continue;
		const end = close[marker]!;
		end.lastIndex = open.lastIndex + 1; // require a nonempty span
		const closer = end.exec(text);
		if (!closer) {
			exhausted.add(marker);
			continue;
		}
		if (plainStart < opener.index) segments.push({ text: text.slice(plainStart, opener.index), style: "plain" });
		segments.push({ text: text.slice(open.lastIndex, closer.index), style: marker === "`" ? "code" : marker.length === 2 ? "bold" : "plain" });
		plainStart = open.lastIndex = end.lastIndex;
	}
	if (plainStart < text.length) segments.push({ text: text.slice(plainStart), style: "plain" });
	return segments;
}
