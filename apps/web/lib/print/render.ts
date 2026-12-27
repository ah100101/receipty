import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import QRCode from "qrcode";
import satori from "satori";
import sharp from "sharp";
import { serviceOrigin } from "@/lib/environment";
import { maximumImageInputPixels, MediaBlobMissingError, ownsAllPrintableMedia, readMediaBytes } from "@/lib/media/media";
import {
  canonicalImageRendering,
  printedTextsOf,
  slipIconPaths,
  stampedDate,
  type ImageElement,
  type PhotoElement,
  type PrintDocument,
  type PrintElement,
  type SlipFrame,
  type SlipIcon,
  type UploadedPrintDocument,
} from "@receipty/shared/print-document";
import { analyzeReceiptText, findUnprintableGraphemes, textContainsVerifiedEmoji } from "./emoji";
import {
  applyToneLut,
  blackBelowLuminance,
  defaultDotGainLut,
  ditherSerpentineFloydSteinberg,
  invertedBlackBelowLuminance,
  isStrictlyBiLevel,
  paperWidthDots,
  thermalPhotoProfile,
  thresholdGreyscale,
  thresholdGreyscaleWithPolarity,
  type InvertedRect,
} from "./halftone";

export { blackBelowLuminance, invertedBlackBelowLuminance, paperWidthDots };

// Turns a print document into the exact dots a 576-dot thermal head prints. Layout runs in
// satori with font files from this repo, so a slip looks the same on every machine.

const dotsPerMillimeter = 8;
export const maximumSlipHeightDots = 6000;

const defaultSidePaddingDots = 16;
// Leaves clean breathing room inside solid, double, notched-ticket, and corner-mark frames.
const framedSidePaddingDots = 30;
const gapBetweenElementsDots = 14;
const ruleThicknessDots = 3;

// A camera/booth photo spans the slip's content width and is at most this tall.
const maximumPhotoHeightDots = 720;

const qrQuietZoneModules = 4;
const targetQrTotalWidthDots = 264;
const minimumQrModuleDots = 4;
const minimumCheckboxColumnWidthDots = 180;

// The Rongta printed 1,024-row raster commands on the bench, so taller slips are sent as several.
const rasterBandRows = 1024;
// The cutter sits above the print head. Feed the last rows past it, then cut.
const feedAndCut = Buffer.from("\n\n\n\n\n\x1dV\x00", "latin1");
const defaultPreviewSlipId = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";

/** A valid document that cannot go on paper. The message is safe to show to the caller. */
export class PrintDocumentRenderError extends Error {}

/** A document that would print longer than the printer allows. A shorter version of it may fit. */
export class PrintDocumentTooLongError extends PrintDocumentRenderError {}

const quoted = (characters: string[]) => characters.map((character) => `“${character}”`).join(", ");

/** Characters the slip fonts lack, found before or while drawing. renderPrintDocument names the elements that hold them. */
class UnprintableCharactersError extends PrintDocumentRenderError {
  readonly characters: string[];
  constructor(characters: string[]) {
    super(`The printer can’t print ${quoted(characters)}. Remove ${characters.length === 1 ? "it" : "them"}, then try again.`);
    this.characters = characters;
  }
}

/** Where each unprintable grapheme sits, such as “你” in elements[2] (text), so the refusal says what to change. */
function unprintableIn(document: PrintDocument, characters: string[]): PrintDocumentRenderError {
  const places = document.elements.flatMap((element, index) => {
    const texts = printedTextsOf(element);
    const found = characters.filter((character) => texts.some((text) => text.includes(character)));
    return found.length ? [`${quoted(found)} in elements[${index}] (${element.type})`] : [];
  });
  if (!places.length) return new UnprintableCharactersError(characters);
  return new PrintDocumentRenderError(
    `The printer can’t print ${places.join(", or ")}. Remove ${characters.length === 1 ? "it" : "them"}, then try again.`,
  );
}

export type SlipRaster = {
  widthDots: number;
  heightDots: number;
  /** One byte per dot, row by row: 0 is black and 255 is white. */
  dots: Buffer;
};

type SlipFont = { name: string; weight: 400 | 600; style: "normal"; data: Buffer };

let slipFonts: Promise<SlipFont[]> | undefined;
function loadSlipFonts() {
  // Literal paths let Next.js trace the font files into the function bundle.
  return (slipFonts ??= Promise.all([
    readFile(join(process.cwd(), "lib/print/fonts/IBMPlexMono-Regular.woff")).then(
      (data): SlipFont => ({ name: "IBM Plex Mono", weight: 400, style: "normal", data }),
    ),
    readFile(join(process.cwd(), "lib/print/fonts/IBMPlexMono-SemiBold.woff")).then(
      (data): SlipFont => ({ name: "IBM Plex Mono", weight: 600, style: "normal", data }),
    ),
  ]).catch((error) => {
    slipFonts = undefined;
    throw error;
  }));
}

let emojiFont: Promise<SlipFont> | undefined;
function loadEmojiFont() {
  // Loaded lazily only when a slip actually contains a verified monochrome emoji grapheme.
  return (emojiFont ??= readFile(join(process.cwd(), "lib/print/fonts/NotoEmoji-SemiBold.woff2"))
    .then((data): SlipFont => ({ name: "Noto Emoji", weight: 600, style: "normal", data }))
    .catch((error) => {
      emojiFont = undefined;
      throw error;
    }));
}

type ExtraBoxProps = {
  "data-polarity"?: "inverted";
};

function box(style: CSSProperties, children?: ReactNode, extra?: ExtraBoxProps): ReactElement {
  // Satori defaults to content-box, which causes width: "100%" + padding/border to overflow.
  return { type: "div", key: null, props: { ...extra, style: { boxSizing: "border-box", ...style }, children } };
}

const wrappedText: CSSProperties = { display: "block", whiteSpace: "pre-wrap", wordBreak: "break-word" };

function richText(text: string): ReactNode {
  const { runs } = analyzeReceiptText(text);
  if (runs.length === 0) return "";
  if (runs.length === 1 && runs[0].kind === "mono") return runs[0].text;
  return runs.map((run, index): ReactNode =>
    run.kind === "emoji"
      ? ({
          type: "span",
          key: String(index),
          props: { style: { fontFamily: "Noto Emoji", fontWeight: 600 }, children: run.text },
        } satisfies ReactElement)
      : run.text,
  );
}

function svgImage(svg: string, width: number, height: number): ReactElement {
  const source = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  return { type: "img", key: null, props: { src: source, width, height } };
}

const replyPathPattern = /^\/reply\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isReplyQrUrl(href: string): boolean {
  if (!URL.canParse(href)) return false;
  return replyPathPattern.test(new URL(href).pathname);
}

function createQrModules(href: string, byteMode: boolean) {
  if (!href.isWellFormed()) throw new PrintDocumentRenderError("A QR link contains invalid text.");
  try {
    const payload = byteMode ? [{ data: Buffer.from(href, "utf8"), mode: "byte" as const }] : href;
    return QRCode.create(payload, { errorCorrectionLevel: "M" }).modules;
  } catch {
    throw new PrintDocumentRenderError("A QR link is invalid or too long to print legibly.");
  }
}

function minimumQrWidthDots(href: string, byteMode: boolean): number {
  const modules = createQrModules(href, byteMode);
  return (modules.size + 2 * qrQuietZoneModules) * minimumQrModuleDots;
}

function qrCode(href: string, availableWidthDots: number, byteMode: boolean): { image: ReactElement; widthDots: number } {
  const modules = createQrModules(href, byteMode);
  const totalModules = modules.size + 2 * qrQuietZoneModules;
  const target = Math.min(targetQrTotalWidthDots, availableWidthDots);
  const moduleDots = Math.max(minimumQrModuleDots, Math.floor(target / totalModules));
  const widthDots = totalModules * moduleDots;
  if (widthDots > availableWidthDots) throw new PrintDocumentRenderError("A QR link is too long to print legibly.");
  const quietOffset = qrQuietZoneModules * moduleDots;
  let darkModules = "";
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (!modules.get(row, column)) continue;
      let runLength = 1;
      while (column + runLength < modules.size && modules.get(row, column + runLength)) runLength++;
      darkModules += `<rect x="${quietOffset + column * moduleDots}" y="${quietOffset + row * moduleDots}" width="${runLength * moduleDots}" height="${moduleDots}"/>`;
      column += runLength - 1;
    }
  }
  const drawing =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthDots}" height="${widthDots}" shape-rendering="crispEdges">` +
    `<rect width="${widthDots}" height="${widthDots}" fill="white"/>${darkModules}</svg>`;
  return { image: svgImage(drawing, widthDots, widthDots), widthDots };
}

const bodyFontSizeDots = 26;
const bodyLineHeight = 1.35;
const smallFontSizeDots = 21;
const headingFontSizeDots = { small: 28, medium: 36, large: 48 } as const;
const emphasisFontSizeDots = { medium: 52, large: 78, huge: 104 } as const;
// A monospace character is 0.6 of the font size wide.
const bodyCharacterWidthDots = bodyFontSizeDots * 0.6;
const iconSizesDots = { small: 48, medium: 96, large: 136 } as const;
const spacerSizesDots = { small: 12, medium: 28, large: 52 } as const;
const checkboxBoxDots = 28;
const checkboxMarkerWidthDots = 38;

type Alignment = "left" | "center" | undefined;

/** Puts a box that is only as wide as its content at the left or in the middle of the slip. */
function aligned(alignment: Alignment, child: ReactElement): ReactElement {
  return box({ display: "flex", justifyContent: alignment === "center" ? "center" : "flex-start", maxWidth: "100%" }, child);
}

/** Text across the available width, left or centred, never overflowing its parent. */
function textBox(style: CSSProperties, alignment: Alignment, text: string, extra?: ExtraBoxProps): ReactElement {
  return box(
    { ...wrappedText, maxWidth: "100%", ...style, textAlign: alignment === "center" ? "center" : "left" },
    richText(text),
    extra,
  );
}

function pixelIcon(icon: SlipIcon, size: "small" | "medium" | "large" = "medium", availableWidthDots: number): ReactElement {
  const dots = Math.min(iconSizesDots[size], availableWidthDots);
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="${dots}" height="${dots}" shape-rendering="crispEdges"><path d="${slipIconPaths[icon]}" fill="black" fill-rule="evenodd"/></svg>`;
  return svgImage(drawing, dots, dots);
}

function checkboxIcon(done: boolean): ReactElement {
  const checkmark = done
    ? `<polyline points="6,14 12,20 22,8" fill="none" stroke="black" stroke-width="3.5" stroke-linecap="square" stroke-linejoin="miter"/>`
    : "";
  const drawing =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="${checkboxBoxDots}" height="${checkboxBoxDots}">` +
    `<path d="M0 0h28v28H0zM3 3v22h22V3z" fill="black" fill-rule="evenodd" shape-rendering="crispEdges"/>` +
    `${checkmark}</svg>`;
  return svgImage(drawing, checkboxBoxDots, checkboxBoxDots);
}

function listBox(element: Extract<PrintElement, { type: "list" }>): ReactElement {
  const isCheckbox = element.style === "checkbox";
  const markerCharacters = element.style === "numbered" ? String(element.items.length).length + 1 : 1;
  const markerWidthDots = isCheckbox ? checkboxMarkerWidthDots : Math.ceil(markerCharacters * bodyCharacterWidthDots) + 12;
  return box(
    { display: "flex", flexDirection: "column", gap: isCheckbox ? 8 : 6, width: "100%" },
    element.items.map((item, index) => {
      const text = typeof item === "string" ? item : item.text;
      const done = typeof item !== "string" && item.done;
      const markerNode = isCheckbox
        ? checkboxIcon(done)
        : element.style === "bullet"
          ? "•"
          : `${index + 1}.`;
      return box({ display: "flex", alignItems: "flex-start", width: "100%" }, [
        box(
          isCheckbox
            ? { display: "flex", width: markerWidthDots, flexShrink: 0, paddingTop: 3 }
            : { width: markerWidthDots, flexShrink: 0 },
          markerNode,
        ),
        box({ ...wrappedText, flexGrow: 1, flexShrink: 1, minWidth: 0 }, richText(text)),
      ]);
    }),
  );
}

function tableBox(element: Extract<PrintElement, { type: "table" }>): ReactElement {
  const style = element.style ?? "plain";
  const rows = element.rows.map((row, index) => {
    const isLast = index === element.rows.length - 1;
    const rowStyle: CSSProperties = {
      display: "flex",
      justifyContent: "space-between",
      alignItems: style === "dotted" ? "flex-end" : "flex-start",
      gap: style === "dotted" ? 10 : 16,
      width: "100%",
      ...(style === "ruled" || style === "boxed"
        ? {
            padding: style === "boxed" ? "8px 12px" : "4px 0 8px",
            ...(!isLast ? { borderBottom: "2px solid black" } : {}),
          }
        : {}),
    };
    if (style === "dotted") {
      return box(rowStyle, [
        box({ ...wrappedText, flexShrink: 1, minWidth: 0 }, richText(row.label)),
        box({ flexGrow: 1, flexShrink: 1, minWidth: 12, height: 1, borderBottom: "3px dotted black", marginBottom: 7 }),
        box({ ...wrappedText, flexShrink: 0, maxWidth: "45%", fontWeight: 600, textAlign: "right" }, richText(row.value)),
      ]);
    }
    return box(rowStyle, [
      box({ ...wrappedText, flexGrow: 1, flexShrink: 1, minWidth: 0 }, richText(row.label)),
      box({ ...wrappedText, flexShrink: 0, maxWidth: "45%", fontWeight: 600, textAlign: "right" }, richText(row.value)),
    ]);
  });
  if (style === "boxed") {
    return box({ display: "flex", flexDirection: "column", width: "100%", border: `${ruleThicknessDots}px solid black` }, rows);
  }
  return box({ display: "flex", flexDirection: "column", width: "100%", gap: style === "ruled" ? 4 : 6 }, rows);
}

function dividerBox(
  style: Extract<PrintElement, { type: "divider" }>["style"],
  availableWidthDots: number,
): ReactElement {
  const width = Math.max(24, Math.floor(availableWidthDots));
  if (style === "double")
    return box({
      width: "100%",
      height: 3 * ruleThicknessDots,
      borderTop: `${ruleThicknessDots}px solid black`,
      borderBottom: `${ruleThicknessDots}px solid black`,
    });
  if (style === "thick") {
    return box({ width: "100%", height: 8, backgroundColor: "black" });
  }
  if (style === "dotted") {
    const step = 12;
    const count = Math.floor(width / step);
    const offset = Math.floor((width - (count * step - 8)) / 2);
    let dots = "";
    for (let i = 0; i < count; i++) {
      dots += `<rect x="${offset + i * step}" y="0" width="4" height="4" fill="black"/>`;
    }
    return svgImage(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="4" shape-rendering="crispEdges">${dots}</svg>`,
      width,
      4,
    );
  }
  if (style === "stars") {
    return box({ display: "flex", alignItems: "center", width: "100%", gap: 14 }, [
      box({ flexGrow: 1, borderTop: "2px solid black" }),
      box({ fontSize: smallFontSizeDots, fontWeight: 600, letterSpacing: 6, flexShrink: 0 }, "* * *"),
      box({ flexGrow: 1, borderTop: "2px solid black" }),
    ]);
  }
  if (style === "wave") {
    const halfPeriod = 12;
    const height = 12;
    const segments = Math.max(2, Math.floor(width / halfPeriod));
    const drawnWidth = segments * halfPeriod;
    const xStart = Math.floor((width - drawnWidth) / 2);
    let points = "";
    for (let i = 0; i <= segments; i++) {
      const x = xStart + i * halfPeriod;
      const y = i % 2 === 0 ? 2 : height - 2;
      points += `${x},${y} `;
    }
    return svgImage(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><polyline points="${points.trim()}" fill="none" stroke="black" stroke-width="3" stroke-linejoin="miter"/></svg>`,
      width,
      height,
    );
  }
  if (style === "checker") {
    const cell = 8;
    const cols = Math.max(2, Math.floor(width / cell));
    const xStart = Math.floor((width - cols * cell) / 2);
    let rects = "";
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < cols; col++) {
        if ((row + col) % 2 === 0) {
          rects += `<rect x="${xStart + col * cell}" y="${row * cell}" width="${cell}" height="${cell}" fill="black"/>`;
        }
      }
    }
    return svgImage(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${cell * 2}" shape-rendering="crispEdges">${rects}</svg>`,
      width,
      cell * 2,
    );
  }
  return box({ width: "100%", borderTop: `${ruleThicknessDots}px ${style === "solid" ? "solid" : "dashed"} black` });
}

function starSvg(kind: "full" | "half" | "empty", size: number): ReactElement {
  const starPoints = "12,1 15.2,8.2 23,9 17.2,14.3 18.8,22 12,18.1 5.2,22 6.8,14.3 1,9 8.8,8.2";
  const body =
    kind === "full"
      ? `<polygon points="${starPoints}" fill="black" stroke="black" stroke-width="1.8" stroke-linejoin="miter"/>`
      : kind === "half"
        ? `<defs><clipPath id="h"><rect x="0" y="0" width="12" height="24"/></clipPath></defs><polygon points="${starPoints}" fill="black" clip-path="url(#h)"/><polygon points="${starPoints}" fill="none" stroke="black" stroke-width="2" stroke-linejoin="miter"/>`
        : `<polygon points="${starPoints}" fill="none" stroke="black" stroke-width="2" stroke-linejoin="miter"/>`;
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">${body}</svg>`, size, size);
}

function meterBox(element: Extract<PrintElement, { type: "meter" }>, availableWidthDots: number): ReactElement {
  const clamped = Math.max(0, Math.min(element.max, element.value));
  const ratio = element.max > 0 ? clamped / element.max : 0;
  const style = element.style ?? "bar";
  const header =
    element.label || element.valueLabel
      ? box({ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, width: "100%" }, [
          box(
            { ...wrappedText, fontSize: smallFontSizeDots, fontWeight: 600, flexGrow: 1, flexShrink: 1, minWidth: 0 },
            richText(element.label ?? ""),
          ),
          box(
            { ...wrappedText, fontSize: smallFontSizeDots, fontWeight: 600, flexShrink: 0, maxWidth: "45%", textAlign: "right" },
            richText(element.valueLabel ?? ""),
          ),
        ])
      : null;

  let graphic: ReactElement;
  if (style === "stars") {
    const count = Number.isInteger(element.max) && element.max >= 1 && element.max <= 10 ? element.max : 5;
    const filled = ratio * count;
    const gap = count > 7 ? 4 : 6;
    const maxFitting = Math.max(16, Math.floor((availableWidthDots - (count - 1) * gap) / count));
    const starSize = Math.min(count > 6 ? 28 : 34, maxFitting);
    graphic = box(
      { display: "flex", alignItems: "center", gap },
      Array.from({ length: count }, (_, i) => {
        const diff = filled - i;
        const kind = diff >= 0.75 ? "full" : diff >= 0.25 ? "half" : "empty";
        return starSvg(kind, starSize);
      }),
    );
  } else if (style === "blocks") {
    const count = Number.isInteger(element.max) && element.max >= 2 && element.max <= 12 ? element.max : 10;
    const filledCount = Math.round(ratio * count);
    graphic = box(
      { display: "flex", alignItems: "center", width: "100%", gap: count > 10 ? 4 : 6 },
      Array.from({ length: count }, (_, i) =>
        box({
          flexGrow: 1,
          height: 22,
          border: `${ruleThicknessDots}px solid black`,
          backgroundColor: i < filledCount ? "black" : "white",
        }),
      ),
    );
  } else {
    const fillPercent = Math.round(ratio * 100);
    graphic = box(
      {
        display: "flex",
        width: "100%",
        height: 24,
        border: `${ruleThicknessDots}px solid black`,
        padding: 3,
      },
      fillPercent > 0 ? box({ width: `${fillPercent}%`, height: "100%", backgroundColor: "black" }) : undefined,
    );
  }

  return box({ display: "flex", flexDirection: "column", width: "100%", gap: 6 }, header ? [header, graphic] : [graphic]);
}

type ContainerStyle = "plain" | "boxed" | "dashed" | "double" | "ruled" | undefined;

const containerMetrics = {
  double: { outerBorder: ruleThicknessDots, outerPadding: 4, innerBorder: 2, innerPaddingY: 10, innerPaddingX: 12 },
  ruled: { borderLeft: 2 * ruleThicknessDots, paddingLeft: 16 },
  bordered: { border: ruleThicknessDots, paddingY: 12, paddingX: 14 },
} as const;

/** Horizontal dots consumed by a styled container's borders and padding. */
function containerHorizontalInset(style: ContainerStyle): number {
  if (!style || style === "plain") return 0;
  if (style === "double") {
    const m = containerMetrics.double;
    return 2 * (m.outerBorder + m.outerPadding + m.innerBorder + m.innerPaddingX);
  }
  if (style === "ruled") return containerMetrics.ruled.borderLeft + containerMetrics.ruled.paddingLeft;
  return 2 * (containerMetrics.bordered.border + containerMetrics.bordered.paddingX);
}

function wrapContainerStyle(style: ContainerStyle, inner: ReactElement): ReactElement {
  if (!style || style === "plain") return inner;
  if (style === "double") {
    const m = containerMetrics.double;
    return box(
      { display: "flex", flexDirection: "column", width: "100%", border: `${m.outerBorder}px solid black`, padding: m.outerPadding },
      box(
        {
          display: "flex",
          flexDirection: "column",
          width: "100%",
          border: `${m.innerBorder}px solid black`,
          padding: `${m.innerPaddingY}px ${m.innerPaddingX}px`,
        },
        inner,
      ),
    );
  }
  if (style === "ruled") {
    const m = containerMetrics.ruled;
    return box(
      { display: "flex", flexDirection: "column", width: "100%", borderLeft: `${m.borderLeft}px solid black`, paddingLeft: m.paddingLeft },
      inner,
    );
  }
  const m = containerMetrics.bordered;
  return box(
    {
      display: "flex",
      flexDirection: "column",
      width: "100%",
      border: `${m.border}px ${style === "dashed" ? "dashed" : "solid"} black`,
      padding: `${m.paddingY}px ${m.paddingX}px`,
    },
    inner,
  );
}

/** Internal QR element for self-referencing slip links (encoded in deterministic byte mode). */
type InternalQrElement = { type: "internal-qr"; href: string; label: string; align?: "left" | "center" };
/** `slipId` names the print job, whose page at /s/{slipId} a hidden message's code opens. */
type DrawnElement = Exclude<PrintElement, PhotoElement | ImageElement> | InternalQrElement;

function isCompactInlineElement(element: DrawnElement): boolean {
  return element.type === "icon" || element.type === "tag" || element.type === "date";
}

function minimumRowChildWidthDots(child: DrawnElement, slipId: string, defaultBasisDots: number, innerWidthDots: number): number {
  if (child.type === "qr") {
    return Math.min(innerWidthDots, Math.max(defaultBasisDots, minimumQrWidthDots(child.href, isReplyQrUrl(child.href))));
  }
  if (child.type === "hidden") {
    return Math.min(innerWidthDots, Math.max(defaultBasisDots, minimumQrWidthDots(slipPageUrl(slipId), true)));
  }
  if (child.type === "internal-qr") {
    return Math.min(innerWidthDots, Math.max(defaultBasisDots, minimumQrWidthDots(child.href, true)));
  }
  if (child.type === "list" && child.style === "checkbox") {
    return Math.min(innerWidthDots, Math.max(defaultBasisDots, minimumCheckboxColumnWidthDots));
  }
  return defaultBasisDots;
}

function elementBox(element: DrawnElement, slipId: string, availableWidthDots: number): ReactElement {
  switch (element.type) {
    case "heading": {
      const fontSize = headingFontSizeDots[element.size ?? "medium"];
      const heading: CSSProperties = { fontSize, fontWeight: 600, lineHeight: 1.2 };
      if (element.style === "boxed")
        return textBox({ ...heading, width: "100%", border: `${ruleThicknessDots}px solid black`, padding: "8px 14px" }, element.align, element.text);
      if (element.style === "inverted")
        return textBox(
          { ...heading, width: "100%", backgroundColor: "black", color: "white", padding: "8px 14px" },
          element.align,
          element.text,
          { "data-polarity": "inverted" },
        );
      if (element.style === "banner")
        return box(
          {
            display: "flex",
            flexDirection: "column",
            width: "100%",
            gap: 6,
            borderTop: `${ruleThicknessDots}px solid black`,
            borderBottom: `${ruleThicknessDots}px solid black`,
            padding: "8px 0",
          },
          [
            box({ width: "100%", borderTop: "2px solid black" }),
            textBox({ ...heading, width: "100%" }, element.align ?? "center", element.text),
            box({ width: "100%", borderBottom: "2px solid black" }),
          ],
        );
      if (element.style === "underlined")
        return textBox(
          { ...heading, width: "100%", borderBottom: `${2 * ruleThicknessDots}px solid black`, paddingBottom: 6 },
          element.align,
          element.text,
        );
      if (element.style === "ribbon")
        return box(
          { display: "flex", flexDirection: "column", width: "100%", backgroundColor: "black", padding: 5 },
          textBox(
            { ...heading, width: "100%", color: "white", border: "2px solid white", padding: "6px 12px" },
            element.align ?? "center",
            element.text,
          ),
          { "data-polarity": "inverted" },
        );
      return textBox(heading, element.align, element.text);
    }
    case "text":
      if (element.style === "boxed")
        return textBox({ width: "100%", border: `${ruleThicknessDots}px solid black`, padding: "10px 14px" }, element.align, element.text);
      if (element.style === "dashed")
        return textBox({ width: "100%", border: `${ruleThicknessDots}px dashed black`, padding: "10px 14px" }, element.align, element.text);
      if (element.style === "double")
        return box(
          { display: "flex", flexDirection: "column", width: "100%", border: `${ruleThicknessDots}px solid black`, padding: 4 },
          textBox({ width: "100%", border: "2px solid black", padding: "8px 12px" }, element.align, element.text),
        );
      if (element.style === "inverted")
        return textBox(
          { width: "100%", backgroundColor: "black", color: "white", padding: "10px 14px" },
          element.align,
          element.text,
          { "data-polarity": "inverted" },
        );
      if (element.style === "quote")
        return box(
          { display: "flex", width: "100%", gap: 12, padding: "4px 6px" },
          [
            box({
              width: 9,
              flexShrink: 0,
              borderLeft: "4px solid black",
              borderRight: "2px solid black",
            }),
            textBox({ flexGrow: 1, flexShrink: 1, minWidth: 0, lineHeight: 1.45 }, element.align, element.text),
          ],
        );
      if (element.style === "ruled")
        return textBox({ width: "100%", borderLeft: `${2 * ruleThicknessDots}px solid black`, paddingLeft: 16 }, element.align, element.text);
      return textBox({}, element.align, element.text);
    case "caption":
      return textBox({ fontSize: smallFontSizeDots }, element.align, element.text);
    case "tag": {
      const solid = element.style === "solid";
      const tagStyle: CSSProperties = solid
        ? { ...wrappedText, fontSize: smallFontSizeDots, fontWeight: 600, padding: "3px 12px", backgroundColor: "black", color: "white", maxWidth: "100%" }
        : {
            ...wrappedText,
            fontSize: smallFontSizeDots,
            padding: "2px 10px",
            border: `${ruleThicknessDots}px ${element.style === "dashed" ? "dashed" : "solid"} black`,
            maxWidth: "100%",
          };
      return aligned(element.align, box(tagStyle, richText(element.text), solid ? { "data-polarity": "inverted" } : undefined));
    }
    case "emphasis": {
      const base: CSSProperties = { fontSize: emphasisFontSizeDots[element.size], fontWeight: 600, lineHeight: 1.1 };
      if (element.style === "boxed")
        return textBox({ ...base, width: "100%", border: "4px solid black", padding: "8px 14px" }, element.align, element.text);
      if (element.style === "inverted")
        return textBox(
          { ...base, width: "100%", backgroundColor: "black", color: "white", padding: "8px 14px" },
          element.align,
          element.text,
          { "data-polarity": "inverted" },
        );
      return textBox(base, element.align, element.text);
    }
    case "list":
      return listBox(element);
    case "table":
      return tableBox(element);
    case "date": {
      const formatted = stampedDate(element.date);
      if (element.style === "plain") {
        return aligned(element.align, box({ ...wrappedText, fontWeight: 600, letterSpacing: 3, maxWidth: "100%" }, formatted));
      }
      if (element.style === "inverted") {
        return aligned(
          element.align,
          box(
            { ...wrappedText, fontWeight: 600, letterSpacing: 3, padding: "4px 14px", backgroundColor: "black", color: "white", maxWidth: "100%" },
            formatted,
            { "data-polarity": "inverted" },
          ),
        );
      }
      return aligned(
        element.align,
        box({ ...wrappedText, fontWeight: 600, letterSpacing: 3, padding: "4px 14px", border: `${ruleThicknessDots}px solid black`, maxWidth: "100%" }, formatted),
      );
    }
    case "icon":
      return aligned(element.align, pixelIcon(element.icon, element.size, availableWidthDots));
    case "meter":
      return meterBox(element, availableWidthDots);
    case "spacer":
      return box({ height: spacerSizesDots[element.size ?? "medium"] });
    case "divider":
      return dividerBox(element.style, availableWidthDots);
    case "qr":
    case "hidden":
    case "internal-qr": {
      const byteMode = element.type !== "qr" || isReplyQrUrl(element.href);
      const href = element.type === "hidden" ? slipPageUrl(slipId) : element.href;
      const code = qrCode(href, availableWidthDots, byteMode);
      const centered = element.align === "center";
      const label = box(
        { ...wrappedText, fontSize: smallFontSizeDots, flexShrink: 1, minWidth: 0, textAlign: centered ? "center" : "left" },
        richText(element.label),
      );
      // A centred code, or one too wide to leave room beside it, has its label underneath.
      return centered || code.widthDots > availableWidthDots / 2
        ? box({ display: "flex", flexDirection: "column", alignItems: centered ? "center" : "flex-start", gap: 8, width: "100%" }, [code.image, label])
        : box({ display: "flex", alignItems: "center", gap: 16, width: "100%" }, [code.image, label]);
    }
    case "row": {
      const innerWidthDots = Math.max(64, availableWidthDots - containerHorizontalInset(element.style));
      const childGap = 12;
      const flexibleCount = element.children.filter((child) => !isCompactInlineElement(child)).length;
      const allCompact = flexibleCount === 0;
      const flexibleBasisDots = Math.min(
        innerWidthDots,
        160,
        Math.max(80, Math.floor((innerWidthDots - childGap * Math.max(0, flexibleCount - 1)) / Math.max(1, flexibleCount))),
      );
      return wrapContainerStyle(
        element.style,
        box(
          {
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: allCompact ? "center" : "flex-start",
            columnGap: childGap,
            rowGap: 8,
            width: "100%",
          },
          element.children.map((child) => {
            const compact = isCompactInlineElement(child);
            const basisDots = compact
              ? innerWidthDots
              : minimumRowChildWidthDots(child, slipId, flexibleBasisDots, innerWidthDots);
            return box(
              {
                display: "flex",
                flexDirection: "column",
                flexGrow: compact ? 0 : 1,
                flexShrink: compact ? 0 : 1,
                ...(compact ? {} : { flexBasis: `${basisDots}px`, minWidth: 0 }),
                maxWidth: "100%",
              },
              elementBox(child, slipId, basisDots),
            );
          }),
        ),
      );
    }
    case "stack": {
      const innerWidthDots = Math.max(64, availableWidthDots - containerHorizontalInset(element.style));
      return wrapContainerStyle(
        element.style,
        box(
          {
            display: "flex",
            flexDirection: "column",
            width: "100%",
            gap: element.style && element.style !== "plain" ? 8 : 4,
          },
          element.children.map((child) => elementBox(child, slipId, innerWidthDots)),
        ),
      );
    }
  }
}

/** Lays out a slip with satori, recording inverted bounding boxes and any unexpected unprintable segments. */
async function layOut(
  slip: ReactElement,
  includeEmoji: boolean,
): Promise<{ drawing: string; unprintableText: string[]; invertedRects: InvertedRect[] }> {
  const unprintableText: string[] = [];
  const invertedRects: InvertedRect[] = [];
  const fonts = includeEmoji ? [...(await loadSlipFonts()), await loadEmojiFont()] : await loadSlipFonts();
  const drawing = await satori(slip, {
    width: paperWidthDots,
    fonts,
    onNodeDetected(node) {
      const props = (node as { props?: Record<string, unknown> }).props;
      if (props?.["data-polarity"] === "inverted") {
        invertedRects.push({
          left: node.left,
          top: node.top,
          width: node.width,
          height: node.height,
        });
      }
    },
    // Fail-safe backstop: only record segments our verified manifest does not already guarantee.
    loadAdditionalAsset: async (_languageCode, text) => {
      const unknown = findUnprintableGraphemes(text);
      if (unknown.length) unprintableText.push(...unknown);
      return [];
    },
  });
  return { drawing, unprintableText, invertedRects };
}

/** The characters of the text that the slip fonts lack, such as CJK or invalid control sequences. Empty when every one prints. */
async function unprintableCharacters(text: string): Promise<string[]> {
  return findUnprintableGraphemes(text);
}

/**
 * Refuses text the slip fonts cannot print before it is saved. `where` names the
 * text in the reason, such as "this name". Null when every character prints.
 */
export async function unprintableTextRefusal(text: string, where: string): Promise<{ reason: string } | null> {
  const characters = await unprintableCharacters(text);
  if (!characters.length) return null;
  return { reason: `The printer can’t print ${quoted(characters)} in ${where}. Remove ${characters.length === 1 ? "it" : "them"}, then try again.` };
}

/** Whether the slip fonts can print every character of the text cleanly. */
export async function slipFontPrints(text: string): Promise<boolean> {
  return !(await unprintableCharacters(text)).length;
}

function drawnTextsOf(element: DrawnElement): string[] {
  return element.type === "internal-qr" ? [element.label] : printedTextsOf(element);
}

/** Lays out text, codes and rules with satori and turns them into polarity-aware black and white dots. */
async function drawnRaster(
  elements: DrawnElement[],
  slipId: string,
  sidePaddingDots: number,
  normalThreshold = blackBelowLuminance,
  invertedThreshold = invertedBlackBelowLuminance,
): Promise<SlipRaster> {
  const contentWidthDots = paperWidthDots - 2 * sidePaddingDots;
  const includeEmoji = elements.some((element) => drawnTextsOf(element).some(textContainsVerifiedEmoji));
  // Keep an explicit inner `width: contentWidthDots` container with `marginLeft: sidePaddingDots`
  // rather than root padding, because Satori lays out root padding outside `width` and clips the right edge.
  const slip = box(
    {
      display: "flex",
      width: paperWidthDots,
      backgroundColor: "white",
      color: "black",
      fontFamily: "IBM Plex Mono",
      fontSize: bodyFontSizeDots,
      lineHeight: bodyLineHeight,
    },
    box(
      {
        display: "flex",
        flexDirection: "column",
        gap: gapBetweenElementsDots,
        width: contentWidthDots,
        marginLeft: sidePaddingDots,
      },
      elements.map((element) => elementBox(element, slipId, contentWidthDots)),
    ),
  );
  const { drawing, unprintableText, invertedRects } = await layOut(slip, includeEmoji);
  if (unprintableText.length) throw new UnprintableCharactersError([...new Set(unprintableText)]);
  const heightMatch = /<svg\b[^>]*\bheight="(\d+(?:\.\d+)?)"/.exec(drawing);
  const svgHeight = heightMatch ? Number(heightMatch[1]) : 0;
  if (!Number.isFinite(svgHeight) || svgHeight <= 0)
    throw new PrintDocumentRenderError("This receipt has no printable content.");
  if (svgHeight > maximumSlipHeightDots) throw slipTooLong(Math.ceil(svgHeight));
  const { data, info } = await sharp(Buffer.from(drawing))
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== paperWidthDots || info.channels !== 1)
    throw new Error(`Expected a ${paperWidthDots}-dot one-channel slip, got ${info.width} dots and ${info.channels} channels`);
  const dots = thresholdGreyscaleWithPolarity(
    data,
    info.width,
    info.height,
    invertedRects,
    normalThreshold,
    invertedThreshold,
  );
  return { widthDots: info.width, heightDots: info.height, dots };
}

/**
 * Shared thermal-calibrated photo pipeline: orientation, Lanczos resize, mild edge-selective sharpen,
 * reciprocal dot-gain tone LUT (preserving exact 0/255 endpoints), and rolling-row serpentine dithering.
 */
async function renderPhotoGreyscale(bytes: Buffer, contentWidthDots: number, maxHeightDots: number): Promise<SlipRaster> {
  const { data, info } = await sharp(bytes, { limitInputPixels: maximumImageInputPixels })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: contentWidthDots, height: maxHeightDots, fit: "inside", kernel: "lanczos3" })
    .greyscale()
    .sharpen({
      sigma: thermalPhotoProfile.sharpenSigma,
      m1: thermalPhotoProfile.sharpenFlat,
      m2: thermalPhotoProfile.sharpenJagged,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 1) throw new Error(`Expected 1-channel photo raster, got ${info.channels} channels`);
  const toned = applyToneLut(data, defaultDotGainLut);
  const dots = ditherSerpentineFloydSteinberg(toned, info.width, info.height);
  return { widthDots: paperWidthDots, heightDots: info.height, dots };
}

/** A camera/booth photo across the slip in thermal-calibrated dithered black and white dots. */
async function photoRaster(photo: PhotoElement, contentWidthDots: number): Promise<SlipRaster> {
  return renderPhotoGreyscale(await readMediaBytes(photo.mediaId), contentWidthDots, maximumPhotoHeightDots);
}

/**
 * An arbitrary image across the slip in black and white dots. Supports explicit rendering modes
 * (`pixel`, `line-art`, `photo`, and cliff-free `auto`) while respecting overall slip length limits.
 */
async function imageRaster(
  image: ImageElement,
  contentWidthDots: number,
  remainingHeightDots: number,
  accumulatedHeightBeforeImage: number,
  readImageBytes: (mediaId: string) => Promise<Buffer> = readMediaBytes,
): Promise<SlipRaster> {
  let bytes: Buffer;
  try {
    bytes = await readImageBytes(image.mediaId);
  } catch (error) {
    if (error instanceof MediaBlobMissingError) {
      throw new PrintDocumentRenderError("One of the images on this receipt is unavailable or has expired.");
    }
    throw error;
  }

  let orientedWidth = 0;
  let orientedHeight = 0;
  try {
    const meta = await sharp(bytes, { limitInputPixels: maximumImageInputPixels }).metadata();
    if (meta.format === "svg")
      throw new PrintDocumentRenderError("Receipt images must be PNG, JPEG, or WebP files, not SVG. Render it to a PNG file first.");
    const transposed = (meta.orientation ?? 1) >= 5 && (meta.orientation ?? 1) <= 8;
    orientedWidth = transposed ? (meta.height ?? 0) : (meta.width ?? 0);
    orientedHeight = transposed ? (meta.width ?? 0) : (meta.height ?? 0);
  } catch (error) {
    if (error instanceof PrintDocumentRenderError) throw error;
    throw new PrintDocumentRenderError("One of the images on this receipt could not be rendered.");
  }

  const mode = canonicalImageRendering(image.rendering) ?? "auto";

  if (mode === "pixel") {
    if (orientedWidth > contentWidthDots) {
      throw new PrintDocumentRenderError(
        `Pixel-mode image is ${orientedWidth}×${orientedHeight} dots, which exceeds the ${contentWidthDots}-dot printable width. ` +
          `Resize it to fit or use rendering: "line-art" or "auto".`,
      );
    }
    if (orientedHeight > remainingHeightDots) {
      throw slipTooLong(accumulatedHeightBeforeImage + orientedHeight);
    }
    try {
      const rendered = await sharp(bytes, { limitInputPixels: maximumImageInputPixels })
        .rotate()
        .flatten({ background: "#ffffff" })
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      if (rendered.info.channels !== 1) {
        throw new Error(`Expected 1-channel pixel image raster, got ${rendered.info.channels} channels`);
      }
      const dots = thresholdGreyscale(rendered.data, rendered.info.width, rendered.info.height, 128);
      return { widthDots: paperWidthDots, heightDots: rendered.info.height, dots };
    } catch (error) {
      if (error instanceof PrintDocumentRenderError) throw error;
      throw new PrintDocumentRenderError("One of the images on this receipt could not be rendered.");
    }
  }

  if (mode === "photo") {
    try {
      return await renderPhotoGreyscale(bytes, contentWidthDots, maximumSlipHeightDots);
    } catch (error) {
      if (error instanceof PrintDocumentRenderError) throw error;
      throw new PrintDocumentRenderError("One of the images on this receipt could not be rendered.");
    }
  }

  let raw: Buffer;
  let width: number;
  let height: number;
  try {
    const rendered = await sharp(bytes, { limitInputPixels: maximumImageInputPixels })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({
        width: contentWidthDots,
        height: maximumSlipHeightDots,
        fit: "inside",
        ...(mode === "auto" ? { kernel: "lanczos3" as const } : {}),
      })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    raw = rendered.data;
    width = rendered.info.width;
    height = rendered.info.height;
    if (rendered.info.channels !== 1) {
      throw new Error(`Expected 1-channel image raster, got ${rendered.info.channels} channels`);
    }
  } catch (error) {
    if (error instanceof PrintDocumentRenderError) throw error;
    throw new PrintDocumentRenderError("One of the images on this receipt could not be rendered.");
  }

  if (mode === "line-art" || isStrictlyBiLevel(raw)) {
    return {
      widthDots: paperWidthDots,
      heightDots: height,
      dots: thresholdGreyscale(raw, width, height, blackBelowLuminance),
    };
  }

  // Continuous, cliff-free shading path for mixed graphics: exact 0/255 endpoints stay crisp,
  // while any intermediate greys receive the dot-gain LUT and serpentine diffusion with zero normalise() stretch.
  const toned = applyToneLut(raw, defaultDotGainLut);
  return {
    widthDots: paperWidthDots,
    heightDots: height,
    dots: ditherSerpentineFloydSteinberg(toned, width, height),
  };
}

/** Draws an outer frame directly onto the 1-bit raster so text and image slips frame seamlessly. */
function drawFrame(dots: Buffer, heightDots: number, frame: SlipFrame) {
  const fillRect = (x0: number, y0: number, x1: number, y1: number, value = 0) => {
    const left = Math.max(0, Math.min(paperWidthDots - 1, x0));
    const right = Math.max(0, Math.min(paperWidthDots - 1, x1));
    const top = Math.max(0, Math.min(heightDots - 1, y0));
    const bottom = Math.max(0, Math.min(heightDots - 1, y1));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) dots[y * paperWidthDots + x] = value;
    }
  };
  const strokeRect = (inset: number, thickness: number) => {
    const r = paperWidthDots - 1 - inset;
    const b = heightDots - 1 - inset;
    fillRect(inset, inset, r, inset + thickness - 1);
    fillRect(inset, b - thickness + 1, r, b);
    fillRect(inset, inset, inset + thickness - 1, b);
    fillRect(r - thickness + 1, inset, r, b);
  };

  if (frame === "solid") {
    strokeRect(6, 3);
  } else if (frame === "double") {
    strokeRect(6, 3);
    strokeRect(13, 2);
  } else if (frame === "ticket") {
    const inset = 6;
    const notch = 16;
    const r = paperWidthDots - 1 - inset;
    const b = heightDots - 1 - inset;
    // Outer frame with stepped notched corners (innermost edge at 24, safely outside 30-dot padding).
    fillRect(inset + notch, inset, r - notch, inset + 2);
    fillRect(inset + notch, b - 2, r - notch, b);
    fillRect(inset, inset + notch, inset + 2, b - notch);
    fillRect(r - 2, inset + notch, r, b - notch);
    // Corner notch step lines.
    fillRect(inset, inset + notch, inset + notch, inset + notch + 2);
    fillRect(inset + notch, inset, inset + notch + 2, inset + notch);
    fillRect(r - notch, inset + notch, r, inset + notch + 2);
    fillRect(r - notch - 2, inset, r - notch, inset + notch);
    fillRect(inset, b - notch - 2, inset + notch, b - notch);
    fillRect(inset + notch, b - notch, inset + notch + 2, b);
    fillRect(r - notch, b - notch - 2, r, b - notch);
    fillRect(r - notch - 2, b - notch, r - notch, b);
  } else if (frame === "corner-marks") {
    const inset = 6;
    const arm = 22;
    const t = 3;
    const r = paperWidthDots - 1 - inset;
    const b = heightDots - 1 - inset;
    // Top-left (stays strictly in outer 6..9 band along edges, never overlapping 30-dot content).
    fillRect(inset, inset, inset + arm, inset + t - 1);
    fillRect(inset, inset, inset + t - 1, inset + arm);
    // Top-right
    fillRect(r - arm, inset, r, inset + t - 1);
    fillRect(r - t + 1, inset, r, inset + arm);
    // Bottom-left
    fillRect(inset, b - t + 1, inset + arm, b);
    fillRect(inset, b - arm, inset + t - 1, b);
    // Bottom-right
    fillRect(r - arm, b - t + 1, r, b);
    fillRect(r - t + 1, b - arm, r, b);
  }
}

/** Verifies that every `image` element referencing a stored `mediaId` belongs to the caller and has not expired. */
export async function assertPrintableMediaOwnedBy(
  actor: { userId: string },
  document: PrintDocument | UploadedPrintDocument,
): Promise<void> {
  const imageIds = document.elements.flatMap((element) =>
    element.type === "image" && "mediaId" in element && element.mediaId !== undefined ? [element.mediaId] : [],
  );
  if (!imageIds.length) return;
  if (!(await ownsAllPrintableMedia(actor, imageIds)))
    throw new PrintDocumentRenderError("One of the images on this receipt is unavailable or has expired.");
}

function slipTooLong(heightDots: number) {
  const linesToCut = Math.ceil((heightDots - maximumSlipHeightDots) / (bodyFontSizeDots * bodyLineHeight));
  const lengthMm = Math.ceil(heightDots / dotsPerMillimeter);
  return new PrintDocumentTooLongError(
    `The receipt would be ${lengthMm} mm long, and the most is ${maximumSlipHeightDots / dotsPerMillimeter} mm. ` +
      `Cut about ${linesToCut} ${linesToCut === 1 ? "line" : "lines"} of text, or split it into two receipts.`,
  );
}

/** The page a slip's own codes open: its hidden messages and full-size photos. */
const slipPageUrl = (slipId: string) => `${serviceOrigin()}/s/${slipId}`;

/** Request-scoped cache so multi-copy renders fetch and dither each photo once. */
export type PhotoRasterCache = Map<string, Promise<SlipRaster>>;

function cachedPhotoRaster(photo: PhotoElement, contentWidthDots: number, cache?: PhotoRasterCache): Promise<SlipRaster> {
  if (!cache) return photoRaster(photo, contentWidthDots);
  const key = `${photo.mediaId}:${contentWidthDots}`;
  let pending = cache.get(key);
  if (!pending) {
    pending = photoRaster(photo, contentWidthDots);
    cache.set(key, pending);
  }
  return pending;
}

/**
 * `slipId` is the print job's ID, for the codes that open its page. A preview has no job yet, so its codes
 * hold an ID of the same length in deterministic byte mode and the preview is as long as the slip that prints.
 */
export async function renderPrintDocument(
  document: PrintDocument,
  slipId = defaultPreviewSlipId,
  photoRasterCache?: PhotoRasterCache,
  readImageBytes?: (mediaId: string) => Promise<Buffer>,
): Promise<SlipRaster> {
  // Validate all document text upfront with exact grapheme attribution before reading any blobs or laying out.
  const allUnprintable: string[] = [];
  const seenUnprintable = new Set<string>();
  for (const element of document.elements) {
    for (const text of printedTextsOf(element)) {
      for (const bad of findUnprintableGraphemes(text)) {
        if (!seenUnprintable.has(bad)) {
          seenUnprintable.add(bad);
          allUnprintable.push(bad);
        }
      }
    }
  }
  if (allUnprintable.length) throw unprintableIn(document, allUnprintable);

  const frame: SlipFrame = document.frame ?? "none";
  const framed = frame !== "none";
  const sidePaddingDots = framed ? framedSidePaddingDots : defaultSidePaddingDots;
  const contentWidthDots = paperWidthDots - 2 * sidePaddingDots;

  // Photos and images are rasterized on their own, so their dots line up with the print head.
  // The text/layout elements between them are drawn together.
  const runs: (DrawnElement[] | PhotoElement | ImageElement)[] = [];
  for (const element of document.elements) {
    const lastRun = runs.at(-1);
    if (element.type === "photo") {
      runs.push(element);
      if (element.fullSizeLink)
        runs.push([{ type: "internal-qr", href: slipPageUrl(slipId), label: "Scan for the full-size photo", align: "center" }]);
    } else if (element.type === "image") {
      runs.push(element);
    } else if (Array.isArray(lastRun)) lastRun.push(element);
    else runs.push([element]);
  }

  const topDots = framed ? 30 : 16;
  const bottomDots = framed ? 30 : 8;
  const baseImageReader = readImageBytes ?? readMediaBytes;
  const imageBytesCache = new Map<string, Promise<Buffer>>();
  const cachedReadImageBytes = (mediaId: string) => {
    let pending = imageBytesCache.get(mediaId);
    if (!pending) {
      pending = baseImageReader(mediaId);
      imageBytesCache.set(mediaId, pending);
    }
    return pending;
  };

  // Render runs sequentially and fail fast if accumulated height exceeds maximumSlipHeightDots.
  const parts: SlipRaster[] = [];
  let accumulatedHeight = topDots + bottomDots;
  try {
    for (const run of runs) {
      if (parts.length > 0) accumulatedHeight += gapBetweenElementsDots;
      const remainingHeightDots = maximumSlipHeightDots - accumulatedHeight;
      if (remainingHeightDots <= 0) throw slipTooLong(accumulatedHeight + 1);
      let part: SlipRaster;
      if (Array.isArray(run)) {
        part = await drawnRaster(run, slipId, sidePaddingDots);
      } else if (run.type === "image") {
        part = await imageRaster(run, contentWidthDots, remainingHeightDots, accumulatedHeight, cachedReadImageBytes);
      } else {
        part = await cachedPhotoRaster(run, contentWidthDots, photoRasterCache);
      }
      accumulatedHeight += part.heightDots;
      if (accumulatedHeight > maximumSlipHeightDots) throw slipTooLong(accumulatedHeight);
      parts.push(part);
    }
  } catch (error) {
    if (error instanceof UnprintableCharactersError) throw unprintableIn(document, error.characters);
    throw error;
  }

  const heightDots = accumulatedHeight;
  const dots = Buffer.alloc(paperWidthDots * heightDots, 255);
  let top = topDots;
  for (const part of parts) {
    part.dots.copy(dots, top * paperWidthDots);
    top += part.heightDots + gapBetweenElementsDots;
  }
  if (framed) drawFrame(dots, heightDots, frame);
  return { widthDots: paperWidthDots, heightDots, dots };
}

/** Renders text elements with custom polarity thresholds (used by the offline RP326 calibration strip). */
export function renderDrawnElementsForCalibration(
  elements: Exclude<PrintElement, PhotoElement | ImageElement>[],
  normalThreshold: number,
  invertedThreshold: number,
  sidePaddingDots = defaultSidePaddingDots,
): Promise<SlipRaster> {
  return drawnRaster(elements, defaultPreviewSlipId, sidePaddingDots, normalThreshold, invertedThreshold);
}

/** ESC/POS for the printer: initialize, the raster in bands, feed past the cutter and cut. */
export function encodeEscpos(raster: SlipRaster): Buffer {
  const bytesPerRow = raster.widthDots / 8;
  const parts = [Buffer.from([0x1b, 0x40])];
  for (let bandTop = 0; bandTop < raster.heightDots; bandTop += rasterBandRows) {
    const rows = Math.min(rasterBandRows, raster.heightDots - bandTop);
    const band = Buffer.alloc(bytesPerRow * rows);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < raster.widthDots; column++) {
        if (raster.dots[(bandTop + row) * raster.widthDots + column] === 0)
          band[row * bytesPerRow + (column >> 3)] |= 0x80 >> (column & 7);
      }
    }
    // GS v 0: print a raster bit image of bytesPerRow by rows.
    parts.push(Buffer.from([0x1d, 0x76, 0x30, 0, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8]), band);
  }
  parts.push(feedAndCut);
  return Buffer.concat(parts);
}

export function encodePng(raster: SlipRaster): Promise<Buffer> {
  return sharp(raster.dots, { raw: { width: raster.widthDots, height: raster.heightDots, channels: 1 } })
    .png()
    .toBuffer();
}
