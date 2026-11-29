import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import QRCode from "qrcode";
import satori from "satori";
import sharp from "sharp";
import type { PrintDocument, PrintElement } from "./document";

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

const targetQrWidthDots = 240;
const minimumQrModuleDots = 4;

// The Rongta printed 1,024-row raster commands on the bench, so taller slips are sent as several.
const rasterBandRows = 1024;
// The cutter sits above the print head. Feed the last rows past it, then cut.
const feedAndCut = Buffer.from("\n\n\n\n\n\x1dV\x00", "latin1");

/** A valid document that cannot go on paper. The message is safe to show to the caller. */
export class PrintDocumentRenderError extends Error {}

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
  ]));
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

function elementBox(element: PrintElement): ReactElement {
  switch (element.type) {
    case "heading":
      return box({ ...wrappedText, fontSize: 36, fontWeight: 600, lineHeight: 1.25 }, element.text);
    case "text":
      return box(wrappedText, element.text);
    case "caption":
      return box({ ...wrappedText, fontSize: 21 }, element.text);
    case "tag":
      return box(
        { display: "flex" },
        box({ ...wrappedText, fontSize: 21, padding: "2px 10px", border: `${ruleThicknessDots}px solid black` }, element.text),
      );
    case "divider":
      return box({ flexGrow: 1, borderTop: `${ruleThicknessDots}px dashed black` });
    case "qr": {
      const code = qrCode(element.href);
      const label = box({ ...wrappedText, fontSize: 21, flexShrink: 1 }, element.label);
      // A wide code leaves too little room beside it, so its label goes underneath.
      return code.widthDots > contentWidthDots / 2
        ? box({ display: "flex", flexDirection: "column", gap: 8 }, [code.image, label])
        : box({ display: "flex", alignItems: "center", gap: 16 }, [code.image, label]);
    }
    case "row":
      return box(
        { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 },
        element.children.map((child) => box({ display: "flex", flexShrink: 1 }, elementBox(child))),
      );
    case "stack":
      return box({ display: "flex", flexDirection: "column", gap: 4 }, element.children.map(elementBox));
  }
}

export async function renderPrintDocument(document: PrintDocument): Promise<SlipRaster> {
  const slip = box(
    {
      display: "flex",
      width: paperWidthDots,
      backgroundColor: "white",
      color: "black",
      fontFamily: "IBM Plex Mono",
      fontSize: 26,
      lineHeight: 1.35,
    },
    box(
      {
        display: "flex",
        flexDirection: "column",
        gap: gapBetweenElementsDots,
        width: contentWidthDots,
        marginLeft: sidePaddingDots,
        paddingTop: 16,
        paddingBottom: 8,
      },
      document.elements.map(elementBox),
    ),
  );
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
  if (unprintableText.length)
    throw new PrintDocumentRenderError(
      "The slip font cannot print: " + [...new Set(unprintableText)].map((text) => JSON.stringify(text)).join(", "),
    );
  const heightDots = Number(/^<svg width="\d+" height="(\d+)"/.exec(drawing)?.[1]);
  if (!Number.isInteger(heightDots)) throw new Error("The slip drawing has no height");
  if (heightDots > maximumSlipHeightDots)
    throw new PrintDocumentRenderError(
      `The slip would be ${Math.round(heightDots / dotsPerMillimeter)} mm long. The maximum is ${maximumSlipHeightDots / dotsPerMillimeter} mm.`,
    );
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
