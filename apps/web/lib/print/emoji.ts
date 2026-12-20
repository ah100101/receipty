import { emojiLigatureTable, emojiSingleCodePointRanges, monoCodePointRanges } from "./glyph-coverage";

const printableAsciiPattern = /^[\x20-\x7e\r\n\t]*$/;
const graphemeSegmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const emojiLigatureSet = new Set(emojiLigatureTable.split(" "));

function inRanges(codePoint: number, ranges: readonly (readonly [number, number])[]): boolean {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const [start, end] = ranges[mid];
    if (codePoint < start) high = mid - 1;
    else if (codePoint > end) low = mid + 1;
    else return true;
  }
  return false;
}

export type TextRun = {
  kind: "mono" | "emoji";
  text: string;
};

type ClassifiedGrapheme =
  | { kind: "mono"; text: string }
  | { kind: "emoji"; text: string }
  | { kind: "unprintable" };

function classifyGrapheme(grapheme: string): ClassifiedGrapheme {
  if (!grapheme.isWellFormed()) return { kind: "unprintable" };
  if (grapheme === "\n" || grapheme === "\r" || grapheme === "\r\n" || grapheme === "\t") {
    return { kind: "mono", text: grapheme };
  }

  const nfc = grapheme.normalize("NFC");
  const nfcCodePoints = [...nfc];
  if (nfcCodePoints.length === 1) {
    const cp = nfcCodePoints[0].codePointAt(0)!;
    if (inRanges(cp, monoCodePointRanges)) return { kind: "mono", text: nfc };
    if (inRanges(cp, emojiSingleCodePointRanges)) return { kind: "emoji", text: nfc };
    return { kind: "unprintable" };
  }

  // Handle explicit text variation selector (VS15 U+FE0E) on a single supported character.
  if (grapheme.includes("\uFE0E") && !grapheme.includes("\uFE0F")) {
    const stripped = grapheme.replaceAll("\uFE0E", "");
    const strippedCodePoints = [...stripped];
    if (strippedCodePoints.length === 1) {
      const cp = strippedCodePoints[0].codePointAt(0)!;
      if (inRanges(cp, monoCodePointRanges)) return { kind: "mono", text: stripped };
      if (inRanges(cp, emojiSingleCodePointRanges)) return { kind: "emoji", text: stripped };
    }
    return { kind: "unprintable" };
  }

  // Check verified GSUB emoji ligatures (VS16 stripped to match font ligature table keys).
  const strippedVs16 = grapheme.replaceAll("\uFE0F", "");
  if (emojiLigatureSet.has(strippedVs16)) {
    return { kind: "emoji", text: strippedVs16 };
  }

  // Single character with explicit emoji presentation selector (VS16 U+FE0F), e.g., ❤️ ☕️ ☀️ ✈️ ©️.
  if (grapheme.includes("\uFE0F") && !grapheme.includes("\uFE0E")) {
    const strippedCodePoints = [...strippedVs16];
    if (strippedCodePoints.length === 1) {
      const cp = strippedCodePoints[0].codePointAt(0)!;
      if (inRanges(cp, emojiSingleCodePointRanges)) return { kind: "emoji", text: strippedVs16 };
      if (inRanges(cp, monoCodePointRanges)) return { kind: "mono", text: strippedVs16 };
    }
  }

  return { kind: "unprintable" };
}

/**
 * Splits a receipt string into contiguous mono and verified emoji runs while collecting any
 * unsupported source graphemes (preserving exact source strings for error attribution).
 */
export function analyzeReceiptText(text: string): {
  runs: TextRun[];
  hasEmoji: boolean;
  unprintable: string[];
} {
  if (printableAsciiPattern.test(text)) {
    return { runs: text ? [{ kind: "mono", text }] : [], hasEmoji: false, unprintable: [] };
  }
  const runs: TextRun[] = [];
  const unprintable: string[] = [];
  const seenUnprintable = new Set<string>();
  let hasEmoji = false;

  for (const { segment } of graphemeSegmenter.segment(text)) {
    const classified = classifyGrapheme(segment);
    if (classified.kind === "unprintable") {
      if (!seenUnprintable.has(segment)) {
        seenUnprintable.add(segment);
        unprintable.push(segment);
      }
      continue;
    }
    if (classified.kind === "emoji") hasEmoji = true;
    const previous = runs.at(-1);
    if (previous && previous.kind === classified.kind) {
      previous.text += classified.text;
    } else {
      runs.push({ kind: classified.kind, text: classified.text });
    }
  }

  return { runs, hasEmoji, unprintable };
}

export function findUnprintableGraphemes(text: string): string[] {
  return analyzeReceiptText(text).unprintable;
}

export function textContainsVerifiedEmoji(text: string): boolean {
  if (printableAsciiPattern.test(text)) return false;
  return analyzeReceiptText(text).hasEmoji;
}

/**
 * Truncates text to at most `maxCodeUnits` UTF-16 code units without ever splitting a grapheme
 * cluster or surrogate pair (for safe receipt excerpts with emoji).
 */
export function truncateToCodeUnits(text: string, maxCodeUnits: number, suffix = "…"): string {
  if (text.length <= maxCodeUnits) return text;
  const budget = Math.max(0, maxCodeUnits - suffix.length);
  let out = "";
  for (const { segment } of graphemeSegmenter.segment(text)) {
    if (out.length + segment.length > budget) break;
    out += segment;
  }
  return out + suffix;
}
