import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import QRCode from "qrcode";
import satori from "satori";
import sharp from "sharp";
import { serviceOrigin } from "@/lib/environment";
import { maximumImageInputPixels, ownsAllPrintableMedia, readMediaBytes } from "@/lib/media/media";
import { printerIconPaths } from "@receipty/shared/printer-identity";
import {
  printedTextsOf,
  stampedDate,
  type ImageElement,
  type PhotoElement,
  type PrintDocument,
  type PrintElement,
} from "@receipty/shared/print-document";

// Turns a print document into the exact dots a 576-dot thermal head prints. Layout runs in
// satori with font files from this repo, so a slip looks the same on every machine.

export const paperWidthDots = 576;
const dotsPerMillimeter = 8;
export const maximumSlipHeightDots = 4000;

const sidePaddingDots = 16;
const contentWidthDots = paperWidthDots - 2 * sidePaddingDots;
const gapBetweenElementsDots = 14;
const ruleThicknessDots = 3;
// Grey edge pixels darker than this print as black. A higher value thickens thin strokes.
const blackBelowLuminance = 160;

// A photo spans the slip's content width and is at most this tall.
const maximumPhotoHeightDots = 720;
// An agent-drawn image or diagram can be slightly taller (100 mm) so multi-step illustrations stay legible.
const maximumImageHeightDots = 800;

const targetQrWidthDots = 240;
const minimumQrModuleDots = 4;

// The Rongta printed 1,024-row raster commands on the bench, so taller slips are sent as several.
const rasterBandRows = 1024;
// The cutter sits above the print head. Feed the last rows past it, then cut.
const feedAndCut = Buffer.from("\n\n\n\n\n\x1dV\x00", "latin1");

/** A valid document that cannot go on paper. The message is safe to show to the caller. */
export class PrintDocumentRenderError extends Error {}

/** A document that would print longer than the printer allows. A shorter version of it may fit. */
export class PrintDocumentTooLongError extends PrintDocumentRenderError {}

const quoted = (characters: string[]) => characters.map((character) => `“${character}”`).join(", ");

/** Characters the slip font lacks, found while drawing. renderPrintDocument names the elements that hold them. */
class UnprintableCharactersError extends PrintDocumentRenderError {
  readonly characters: string[];
  constructor(characters: string[]) {
    super(`The printer can’t print ${quoted(characters)}. Remove ${characters.length === 1 ? "it" : "them"}, then try again.`);
    this.characters = characters;
  }
}

/** Where each unprintable character sits, such as “🌻” in elements[2] (text), so the refusal says what to change. */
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

function box(style: CSSProperties, children?: ReactNode): ReactElement {
  return { type: "div", key: null, props: { style, children } };
}

const wrappedText: CSSProperties = { whiteSpace: "pre-wrap", wordBreak: "break-word" };

function qrCode(href: string): { image: ReactElement; widthDots: number } {
  const { modules } = QRCode.create(href, { errorCorrectionLevel: "M" });
  const moduleDots = Math.max(minimumQrModuleDots, Math.floor(targetQrWidthDots / modules.size));
  const widthDots = modules.size * moduleDots;
  if (widthDots > contentWidthDots) throw new PrintDocumentRenderError("A QR link is too long to print legibly.");
  let darkModules = "";
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (!modules.get(row, column)) continue;
      let runLength = 1;
      while (column + runLength < modules.size && modules.get(row, column + runLength)) runLength++;
      darkModules += `<rect x="${column * moduleDots}" y="${row * moduleDots}" width="${runLength * moduleDots}" height="${moduleDots}"/>`;
      column += runLength - 1;
    }
  }
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthDots}" height="${widthDots}" shape-rendering="crispEdges">${darkModules}</svg>`;
  const source = "data:image/svg+xml;base64," + Buffer.from(drawing).toString("base64");
  return { image: { type: "img", key: null, props: { src: source, width: widthDots, height: widthDots } }, widthDots };
}

const bodyFontSizeDots = 26;
const bodyLineHeight = 1.35;
const smallFontSizeDots = 21;
const emphasisFontSizeDots = { medium: 52, large: 78, huge: 104 } as const;
// A monospace character is 0.6 of the font size wide.
const bodyCharacterWidthDots = bodyFontSizeDots * 0.6;
const iconSizeDots = 96;

type Alignment = "left" | "center" | undefined;

/** Puts a box that is only as wide as its content at the left or in the middle of the slip. */
function aligned(alignment: Alignment, child: ReactElement): ReactElement {
  return box({ display: "flex", justifyContent: alignment === "center" ? "center" : "flex-start" }, child);
}

/** Text across the slip's width, left or centred. */
function textBox(style: CSSProperties, alignment: Alignment, text: string): ReactElement {
  return box({ ...wrappedText, ...style, textAlign: alignment === "center" ? "center" : "left" }, text);
}

function pixelIcon(icon: keyof typeof printerIconPaths): ReactElement {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="${iconSizeDots}" height="${iconSizeDots}" shape-rendering="crispEdges"><path d="${printerIconPaths[icon]}" fill="black" fill-rule="evenodd"/></svg>`;
  const source = "data:image/svg+xml;base64," + Buffer.from(drawing).toString("base64");
  return { type: "img", key: null, props: { src: source, width: iconSizeDots, height: iconSizeDots } };
}

function listBox(element: Extract<PrintElement, { type: "list" }>): ReactElement {
  const markerCharacters = element.style === "numbered" ? String(element.items.length).length + 1 : element.style === "checkbox" ? 3 : 1;
  const markerWidthDots = Math.ceil(markerCharacters * bodyCharacterWidthDots) + 12;
  return box(
    { display: "flex", flexDirection: "column", gap: 6 },
    element.items.map((item, index) => {
      const text = typeof item === "string" ? item : item.text;
      const done = typeof item !== "string" && item.done;
      const marker = element.style === "bullet" ? "•" : element.style === "numbered" ? `${index + 1}.` : done ? "[x]" : "[ ]";
      return box({ display: "flex" }, [
        box({ width: markerWidthDots, flexShrink: 0 }, marker),
        box({ ...wrappedText, flexGrow: 1, flexShrink: 1 }, text),
      ]);
    }),
  );
}

function tableBox(element: Extract<PrintElement, { type: "table" }>): ReactElement {
  return box(
    { display: "flex", flexDirection: "column", gap: 6 },
    element.rows.map((row) =>
      box({ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }, [
        box({ ...wrappedText, flexShrink: 1 }, row.label),
        box({ ...wrappedText, flexShrink: 1, fontWeight: 600, textAlign: "right" }, row.value),
      ]),
    ),
  );
}

function dividerBox(style: "dashed" | "solid" | "double" | undefined): ReactElement {
  if (style === "double")
    return box({
      flexGrow: 1,
      height: 3 * ruleThicknessDots,
      borderTop: `${ruleThicknessDots}px solid black`,
      borderBottom: `${ruleThicknessDots}px solid black`,
    });
  return box({ flexGrow: 1, borderTop: `${ruleThicknessDots}px ${style === "solid" ? "solid" : "dashed"} black` });
}

/** `slipId` names the print job, whose page at /s/{slipId} a hidden message's code opens. */
type DrawnElement = Exclude<PrintElement, PhotoElement | ImageElement>;

function elementBox(element: DrawnElement, slipId: string): ReactElement {
  switch (element.type) {
    case "heading": {
      const heading: CSSProperties = { fontSize: 36, fontWeight: 600, lineHeight: 1.25 };
      if (element.style === "boxed")
        return textBox({ ...heading, border: `${ruleThicknessDots}px solid black`, padding: "8px 14px" }, element.align, element.text);
      if (element.style === "inverted")
        return textBox({ ...heading, backgroundColor: "black", color: "white", padding: "8px 14px" }, element.align, element.text);
      return textBox(heading, element.align, element.text);
    }
    case "text":
      if (element.style === "boxed")
        return textBox({ border: `${ruleThicknessDots}px solid black`, padding: "10px 14px" }, element.align, element.text);
      if (element.style === "ruled")
        return textBox({ borderLeft: `${2 * ruleThicknessDots}px solid black`, paddingLeft: 16 }, element.align, element.text);
      return textBox({}, element.align, element.text);
    case "caption":
      return textBox({ fontSize: smallFontSizeDots }, element.align, element.text);
    case "tag":
      return aligned(
        element.align,
        box({ ...wrappedText, fontSize: smallFontSizeDots, padding: "2px 10px", border: `${ruleThicknessDots}px solid black` }, element.text),
      );
    case "emphasis":
      return textBox({ fontSize: emphasisFontSizeDots[element.size], fontWeight: 600, lineHeight: 1.1 }, element.align, element.text);
    case "list":
      return listBox(element);
    case "table":
      return tableBox(element);
    case "date":
      return aligned(
        element.align,
        box(
          { fontWeight: 600, letterSpacing: 3, padding: "4px 14px", border: `${ruleThicknessDots}px solid black` },
          stampedDate(element.date),
        ),
      );
    case "icon":
      return aligned(element.align, pixelIcon(element.icon));
    case "divider":
      return dividerBox(element.style);
    case "qr":
    case "hidden": {
      const code = qrCode(element.type === "qr" ? element.href : slipPageUrl(slipId));
      const centered = element.align === "center";
      const label = box({ ...wrappedText, fontSize: smallFontSizeDots, flexShrink: 1, textAlign: centered ? "center" : "left" }, element.label);
      // A centred code, or one too wide to leave room beside it, has its label underneath.
      return centered || code.widthDots > contentWidthDots / 2
        ? box({ display: "flex", flexDirection: "column", alignItems: centered ? "center" : "flex-start", gap: 8 }, [code.image, label])
        : box({ display: "flex", alignItems: "center", gap: 16 }, [code.image, label]);
    }
    case "row":
      return box(
        { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 },
        element.children.map((child) => box({ display: "flex", flexDirection: "column", flexShrink: 1 }, elementBox(child, slipId))),
      );
    case "stack":
      return box(
        { display: "flex", flexDirection: "column", gap: 4 },
        element.children.map((child) => elementBox(child, slipId)),
      );
  }
}

/** Lays out a slip with satori. `unprintableText` lists the text the slip font has no characters for. */
async function layOut(slip: ReactElement): Promise<{ drawing: string; unprintableText: string[] }> {
  const unprintableText: string[] = [];
  const drawing = await satori(slip, {
    width: paperWidthDots,
    fonts: await loadSlipFonts(),
    // Satori asks for more fonts when the slip font lacks a character. There are none to give.
    loadAdditionalAsset: async (_languageCode, text) => {
      unprintableText.push(text);
      return [];
    },
  });
  return { drawing, unprintableText };
}

// IBM Plex Mono covers all printable ASCII plus line breaks/tabs; skip Satori layout for that 99% fast path.
const printableAsciiPattern = /^[\x20-\x7e\r\n\t]*$/;

/** The characters of the text that the slip font lacks, such as an emoji. Empty when every one prints. */
async function unprintableCharacters(text: string): Promise<string[]> {
  if (printableAsciiPattern.test(text)) return [];
  const { unprintableText } = await layOut(box({ ...wrappedText, width: contentWidthDots }, text));
  return [...new Set(unprintableText)];
}

/**
 * Refuses text the slip font cannot print, such as an emoji, before it is saved. `where` names the
 * text in the reason, such as "this name". Null when every character prints.
 */
export async function unprintableTextRefusal(text: string, where: string): Promise<{ reason: string } | null> {
  const characters = await unprintableCharacters(text);
  if (!characters.length) return null;
  const listed = characters.map((character) => `“${character}”`).join(", ");
  return { reason: `The printer can’t print ${listed} in ${where}. Remove ${characters.length === 1 ? "it" : "them"}, then try again.` };
}

/** Whether the slip font has every character of the text. */
export async function slipFontPrints(text: string): Promise<boolean> {
  return !(await unprintableCharacters(text)).length;
}

/** Lays out text, codes and rules with satori and turns them into black and white dots. */
async function drawnRaster(elements: DrawnElement[], slipId: string): Promise<SlipRaster> {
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
      elements.map((element) => elementBox(element, slipId)),
    ),
  );
  const { drawing, unprintableText } = await layOut(slip);
  if (unprintableText.length) throw new UnprintableCharactersError([...new Set(unprintableText)]);
  const heightDots = Number(/<svg\b[^>]*\bheight="(\d+)"/.exec(drawing)?.[1]);
  if (!Number.isInteger(heightDots)) throw new Error("The slip drawing has no height");
  if (heightDots > maximumSlipHeightDots) throw slipTooLong(heightDots);
  const { data, info } = await sharp(Buffer.from(drawing))
    .flatten({ background: "white" })
    .greyscale()
    .threshold(blackBelowLuminance)
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== paperWidthDots || info.channels !== 1)
    throw new Error(`Expected a ${paperWidthDots}-dot one-channel slip, got ${info.width} dots and ${info.channels} channels`);
  return { widthDots: info.width, heightDots: info.height, dots: data };
}

function ditherGreyscale(data: Buffer, width: number, height: number): SlipRaster {
  const levels = Float32Array.from(data);
  const dots = Buffer.alloc(paperWidthDots * height, 255);
  const left = Math.floor((paperWidthDots - width) / 2);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column;
      const dot = levels[index] < 128 ? 0 : 255;
      const error = levels[index] - dot;
      dots[row * paperWidthDots + left + column] = dot;
      if (column + 1 < width) levels[index + 1] += (error * 7) / 16;
      if (row + 1 < height) {
        if (column > 0) levels[index + width - 1] += (error * 3) / 16;
        levels[index + width] += (error * 5) / 16;
        if (column + 1 < width) levels[index + width + 1] += error / 16;
      }
    }
  }
  return { widthDots: paperWidthDots, heightDots: height, dots };
}

function thresholdGreyscale(data: Buffer, width: number, height: number): SlipRaster {
  const dots = Buffer.alloc(paperWidthDots * height, 255);
  const left = Math.floor((paperWidthDots - width) / 2);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      dots[row * paperWidthDots + left + column] = data[row * width + column] < blackBelowLuminance ? 0 : 255;
    }
  }
  return { widthDots: paperWidthDots, heightDots: height, dots };
}

/**
 * A photo across the slip in black and white dots. Floyd–Steinberg error diffusion keeps its
 * greys as patterns of dots, which a threshold would turn into flat black and white.
 */
async function photoRaster(photo: PhotoElement): Promise<SlipRaster> {
  const { data, info } = await sharp(await readMediaBytes(photo.mediaId))
    .rotate()
    .resize({ width: contentWidthDots, height: maximumPhotoHeightDots, fit: "inside" })
    .greyscale()
    .normalise()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return ditherGreyscale(data, info.width, info.height);
}

/**
 * An arbitrary image across the slip in black and white dots. Automatically uses crisp 1-bit
 * thresholding for line art/diagrams (sparse mid-tones) and Floyd–Steinberg dithering for shaded
 * artwork or photos.
 */
async function imageRaster(
  image: ImageElement,
  readImageBytes: (mediaId: string) => Promise<Buffer> = readMediaBytes,
): Promise<SlipRaster> {
  let bytes: Buffer;
  try {
    bytes = await readImageBytes(image.mediaId);
  } catch {
    throw new PrintDocumentRenderError("One of the images on this slip is unavailable or has expired.");
  }
  let raw: Buffer;
  let width: number;
  let height: number;
  try {
    const pipeline = sharp(bytes, { limitInputPixels: maximumImageInputPixels });
    const meta = await pipeline.metadata();
    if (meta.format === "svg")
      throw new PrintDocumentRenderError("Slip images must be PNG, JPEG, or WebP files, not SVG. Render it to a PNG file first.");
    const rendered = await sharp(bytes, { limitInputPixels: maximumImageInputPixels })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({ width: contentWidthDots, height: maximumImageHeightDots, fit: "inside" })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    raw = rendered.data;
    width = rendered.info.width;
    height = rendered.info.height;
  } catch (error) {
    if (error instanceof PrintDocumentRenderError) throw error;
    throw new PrintDocumentRenderError("One of the images on this slip could not be rendered.");
  }
  let midTones = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] >= 45 && raw[i] <= 210) midTones++;
  }
  if (raw.length > 0 && midTones / raw.length < 0.15) {
    return thresholdGreyscale(raw, width, height);
  }
  const normalized = await sharp(raw, { raw: { width, height, channels: 1 } }).normalise().raw().toBuffer();
  return ditherGreyscale(normalized, width, height);
}

/** Verifies that every `image` element on a slip belongs to the caller and has not expired. */
export async function assertPrintableMediaOwnedBy(actor: { userId: string }, document: PrintDocument): Promise<void> {
  const imageIds = document.elements.flatMap((element) => (element.type === "image" ? [element.mediaId] : []));
  if (!imageIds.length) return;
  if (!(await ownsAllPrintableMedia(actor, imageIds)))
    throw new PrintDocumentRenderError("One of the images on this slip is unavailable or has expired.");
}

function slipTooLong(heightDots: number) {
  const linesToCut = Math.ceil((heightDots - maximumSlipHeightDots) / (bodyFontSizeDots * bodyLineHeight));
  return new PrintDocumentTooLongError(
    `The slip would be ${Math.round(heightDots / dotsPerMillimeter)} mm long, and the most is ${maximumSlipHeightDots / dotsPerMillimeter} mm. ` +
      `Cut about ${linesToCut} ${linesToCut === 1 ? "line" : "lines"} of text, or split it into two slips.`,
  );
}

/** The page a slip's own codes open: its hidden messages and full-size photos. */
const slipPageUrl = (slipId: string) => `${serviceOrigin()}/s/${slipId}`;

/** Request-scoped cache so multi-copy renders fetch and dither each photo once. */
export type PhotoRasterCache = Map<string, Promise<SlipRaster>>;

function cachedPhotoRaster(photo: PhotoElement, cache?: PhotoRasterCache): Promise<SlipRaster> {
  if (!cache) return photoRaster(photo);
  let pending = cache.get(photo.mediaId);
  if (!pending) {
    pending = photoRaster(photo);
    cache.set(photo.mediaId, pending);
  }
  return pending;
}

/**
 * `slipId` is the print job's ID, for the codes that open its page. A preview has no job yet, so its codes
 * hold an ID of the same length and the preview is as long as the slip that prints.
 */
export async function renderPrintDocument(
  document: PrintDocument,
  slipId = "00000000-0000-0000-0000-000000000000",
  photoRasterCache?: PhotoRasterCache,
  readImageBytes?: (mediaId: string) => Promise<Buffer>,
): Promise<SlipRaster> {
  // Photos and images are rasterized on their own, so their dots line up with the print head.
  // The text/layout elements between them are drawn together.
  const runs: (DrawnElement[] | PhotoElement | ImageElement)[] = [];
  for (const element of document.elements) {
    const lastRun = runs.at(-1);
    if (element.type === "photo") {
      runs.push(element);
      if (element.fullSizeLink)
        runs.push([{ type: "qr", href: slipPageUrl(slipId), label: "Scan for the full-size photo", align: "center" }]);
    } else if (element.type === "image") {
      runs.push(element);
    } else if (Array.isArray(lastRun)) lastRun.push(element);
    else runs.push([element]);
  }
  let parts: SlipRaster[];
  try {
    parts = await Promise.all(
      runs.map((run) => {
        if (Array.isArray(run)) return drawnRaster(run, slipId);
        if (run.type === "image") return imageRaster(run, readImageBytes);
        return cachedPhotoRaster(run, photoRasterCache);
      }),
    );
  } catch (error) {
    if (error instanceof UnprintableCharactersError) throw unprintableIn(document, error.characters);
    throw error;
  }
  const topDots = 16;
  const bottomDots = 8;
  const heightDots =
    topDots + bottomDots + parts.reduce((total, part) => total + part.heightDots, 0) + gapBetweenElementsDots * (parts.length - 1);
  if (heightDots > maximumSlipHeightDots) throw slipTooLong(heightDots);
  const dots = Buffer.alloc(paperWidthDots * heightDots, 255);
  let top = topDots;
  for (const part of parts) {
    part.dots.copy(dots, top * paperWidthDots);
    top += part.heightDots + gapBetweenElementsDots;
  }
  return { widthDots: paperWidthDots, heightDots, dots };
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
