#!/usr/bin/env python3
"""
Builds apps/web/lib/print/glyph-coverage.ts from the exact committed receipt font binaries:
  - apps/web/lib/print/fonts/IBMPlexMono-Regular.woff
  - apps/web/lib/print/fonts/IBMPlexMono-SemiBold.woff
  - apps/web/lib/print/fonts/NotoEmoji-SemiBold.woff2

Optional: pass --instance-from <path-to-NotoEmoji[wght].ttf> to regenerate NotoEmoji-SemiBold.woff2
at static weight 600 before extracting coverage.

Run with:
  uv run --offline --with fonttools --with brotli python3 scripts/build-emoji-manifest.py
"""
from __future__ import annotations

import argparse
import json
import unicodedata
from pathlib import Path
from fontTools.ttLib import TTFont

REPO_ROOT = Path(__file__).resolve().parent.parent
FONTS_DIR = REPO_ROOT / "apps/web/lib/print/fonts"
MONO_REGULAR = FONTS_DIR / "IBMPlexMono-Regular.woff"
MONO_SEMIBOLD = FONTS_DIR / "IBMPlexMono-SemiBold.woff"
NOTO_EMOJI = FONTS_DIR / "NotoEmoji-SemiBold.woff2"
OUT_TS = REPO_ROOT / "apps/web/lib/print/glyph-coverage.ts"

# Whitespace characters allowed in IBM Plex Mono text runs (excludes NUL, ZWSP, BOM, soft hyphen, line/para separators).
ALLOWED_WHITESPACE = {
    0x09,  # \t
    0x0A,  # \n
    0x0D,  # \r
    0x20,  # space
    0xA0,  # nbsp
    *range(0x2000, 0x200B),  # en/em/thin spaces
    0x202F,  # narrow nbsp
    0x205F,  # medium mathematical space
    0x3000,  # ideographic space
}

# Codepoints that must NOT be accepted as standalone emoji (valid only inside verified ligatures).
STANDALONE_EMOJI_EXCLUDED = {
    *range(0x0000, 0x0080),  # ASCII digits/punctuation/controls belong to IBM Plex Mono
    *range(0x1F1E6, 0x1F200),  # Regional Indicator symbols (must form a valid country-flag ligature)
    *range(0x1F3FB, 0x1F400),  # Fitzpatrick skin-tone modifiers
    0x200D,  # ZWJ
    0x20E3,  # Combining Enclosing Keycap
    0xFE0E,  # VS15
    0xFE0F,  # VS16
    *range(0xE0020, 0xE0080),  # Tag characters (subdivision flags)
}


def compress_ranges(codepoints: list[int]) -> list[list[int]]:
    if not codepoints:
        return []
    ordered = sorted(set(codepoints))
    ranges: list[list[int]] = [[ordered[0], ordered[0]]]
    for cp in ordered[1:]:
        if cp == ranges[-1][1] + 1:
            ranges[-1][1] = cp
        else:
            ranges.append([cp, cp])
    return ranges


def extract_mono_codepoints() -> list[int]:
    regular = TTFont(MONO_REGULAR)
    semibold = TTFont(MONO_SEMIBOLD)
    cmap_r = regular.getBestCmap()
    cmap_b = semibold.getBestCmap()
    glyf_r = regular["glyf"]
    glyf_b = semibold["glyf"]

    supported: set[int] = set(ALLOWED_WHITESPACE)
    for cp in set(cmap_r.keys()) & set(cmap_b.keys()):
        if cp < 0x20 or (0x7F <= cp <= 0x9F):
            continue
        category = unicodedata.category(chr(cp))
        # Reject standalone combining marks, format/control characters, surrogates, and private-use codepoints.
        if category[0] in ("C", "M"):
            continue
        # Must have actual visible contours in BOTH weights (unless explicitly allowed whitespace).
        if glyf_r[cmap_r[cp]].numberOfContours == 0 or glyf_b[cmap_b[cp]].numberOfContours == 0:
            continue
        supported.add(cp)
    return sorted(supported)


def extract_emoji_coverage() -> tuple[list[int], list[str]]:
    font = TTFont(NOTO_EMOJI)
    cmap = font.getBestCmap()
    glyf = font["glyf"]

    # 1. Single-codepoint standalone emoji with real vector outlines.
    singles: list[int] = []
    for cp, glyph_name in sorted(cmap.items()):
        if cp in STANDALONE_EMOJI_EXCLUDED:
            continue
        if glyph_name in (".notdef", "unknownFlag"):
            continue
        if glyf[glyph_name].numberOfContours == 0:
            continue
        category = unicodedata.category(chr(cp))
        if category[0] in ("C", "M"):
            continue
        singles.append(cp)

    # 2. All verified GSUB ligature sequences (flags, keycaps, skin tones, ZWJ sequences, tag flags).
    rev: dict[str, int] = {}
    for cp, glyph_name in sorted(cmap.items()):
        rev.setdefault(glyph_name, cp)

    gsub = font["GSUB"].table
    ligature_sequences: set[str] = set()
    for lookup in gsub.LookupList.Lookup:
        if lookup.LookupType != 4:
            continue
        for subtable in lookup.SubTable:
            for first_glyph, ligatures in subtable.ligatures.items():
                if first_glyph not in rev:
                    continue
                for lig in ligatures:
                    if lig.LigGlyph in (".notdef", "unknownFlag"):
                        continue
                    if glyf[lig.LigGlyph].numberOfContours == 0:
                        continue
                    components = [first_glyph, *lig.Component]
                    if all(comp in rev for comp in components):
                        # Strip VS16 (U+FE0F) when canonicalizing lookup keys; runtime strips VS16 before lookup.
                        seq = "".join(chr(rev[comp]) for comp in components if rev[comp] != 0xFE0F)
                        if seq:
                            ligature_sequences.add(seq)

    return singles, sorted(ligature_sequences)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--instance-from", type=Path, help="Path to upstream NotoEmoji[wght].ttf")
    args = parser.parse_args()

    if args.instance_from:
        from fontTools.varLib.instancer import instantiateVariableFont

        variable = TTFont(args.instance_from)
        static = instantiateVariableFont(variable, {"wght": 600}, static=True)
        static.flavor = "woff2"
        static.save(NOTO_EMOJI)
        print(f"Instanced static wght=600 font to {NOTO_EMOJI} ({NOTO_EMOJI.stat().st_size} bytes)")

    mono_cps = extract_mono_codepoints()
    emoji_singles, emoji_ligatures = extract_emoji_coverage()

    mono_ranges = compress_ranges(mono_cps)
    emoji_single_ranges = compress_ranges(emoji_singles)

    ts = f"""// Auto-generated by scripts/build-emoji-manifest.py from the committed receipt font binaries.
// Do not edit by hand; re-run the generator whenever fonts in apps/web/lib/print/fonts/ change.

/** Inclusive [start, end] Unicode code-point ranges present in both IBM Plex Mono weights. */
export const monoCodePointRanges: readonly (readonly [number, number])[] = {json.dumps(mono_ranges, separators=(",", ":"))};

/** Inclusive [start, end] Unicode code-point ranges with visible outlines in NotoEmoji-SemiBold.woff2. */
export const emojiSingleCodePointRanges: readonly (readonly [number, number])[] = {json.dumps(emoji_single_ranges, separators=(",", ":"))};

/**
 * Space-separated verified GSUB ligature sequences in NotoEmoji-SemiBold.woff2
 * (VS16 U+FE0F stripped for canonical matching). Covers flags, keycaps, skin tones, and ZWJ emoji.
 */
export const emojiLigatureTable = {json.dumps(" ".join(emoji_ligatures), ensure_ascii=False)};
"""
    OUT_TS.write_text(ts, encoding="utf-8")
    print(
        f"Wrote {OUT_TS} ({OUT_TS.stat().st_size} bytes): "
        f"{len(mono_cps)} mono codepoints ({len(mono_ranges)} ranges), "
        f"{len(emoji_singles)} emoji singles ({len(emoji_single_ranges)} ranges), "
        f"{len(emoji_ligatures)} emoji ligatures."
    )


if __name__ == "__main__":
    main()
