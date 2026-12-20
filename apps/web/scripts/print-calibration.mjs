import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import QRCode from "qrcode";
import sharp from "sharp";
import {
  applyToneLut,
  blackBelowLuminance,
  defaultDotGainLut,
  ditherSerpentineFloydSteinberg,
  invertedBlackBelowLuminance,
  paperWidthDots,
  thermalPhotoProfile,
} from "../lib/print/halftone.ts";
import { encodeEscpos, encodePng, renderDrawnElementsForCalibration } from "../lib/print/render.ts";
import { renderPaper } from "../lib/virtual-printer/paper.ts";

const contentWidth = 544;
const sideInset = (paperWidthDots - contentWidth) / 2;
const profileId = `T=${blackBelowLuminance}/${invertedBlackBelowLuminance} G=${thermalPhotoProfile.dotGainGamma} FS-SERP`;

function blankRaster(heightDots) {
  return { widthDots: paperWidthDots, heightDots, dots: Buffer.alloc(paperWidthDots * heightDots, 255) };
}

function concatRasters(parts, gap = 14) {
  const heightDots =
    16 + 12 + parts.reduce((sum, part) => sum + part.heightDots, 0) + gap * Math.max(0, parts.length - 1);
  const dots = Buffer.alloc(paperWidthDots * heightDots, 255);
  let y = 16;
  for (const part of parts) {
    part.dots.copy(dots, y * paperWidthDots);
    y += part.heightDots + gap;
  }
  return { widthDots: paperWidthDots, heightDots, dots };
}

function fillRect(raster, x0, y0, x1, y1, value = 0) {
  const left = Math.max(0, Math.min(raster.widthDots, x0));
  const right = Math.max(left, Math.min(raster.widthDots, x1));
  const top = Math.max(0, Math.min(raster.heightDots, y0));
  const bottom = Math.max(top, Math.min(raster.heightDots, y1));
  for (let y = top; y < bottom; y++) {
    raster.dots.fill(value, y * raster.widthDots + left, y * raster.widthDots + right);
  }
}

/** Band A: 17-step raw Bayer coverage wedge alongside calibrated gamma=1.45 serpentine gradient. */
function buildToneWedgeBand() {
  const height = 104;
  const raster = blankRaster(height);
  const bayer4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];
  const steps = 17;
  const patchWidth = Math.floor(contentWidth / steps);
  const startX = Math.floor((paperWidthDots - patchWidth * steps) / 2);

  // Row 1 (y=0..40): exact raw binary area coverage (0/16 .. 16/16 black dots).
  for (let s = 0; s < steps; s++) {
    const px0 = startX + s * patchWidth;
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < patchWidth; x++) {
        const black = bayer4[y & 3][x & 3] < s;
        raster.dots[y * paperWidthDots + px0 + x] = black ? 0 : 255;
      }
    }
  }
  // Row 2 (y=46..72): smooth raw gradient (no LUT), serpentine F-S.
  const rampW = patchWidth * steps;
  const rawRamp = new Uint8Array(rampW * 26);
  for (let y = 0; y < 26; y++) {
    for (let x = 0; x < rampW; x++) {
      rawRamp[y * rampW + x] = Math.round(((rampW - 1 - x) / (rampW - 1)) * 255);
    }
  }
  const rawDithered = ditherSerpentineFloydSteinberg(rawRamp, rampW, 26);
  rawDithered.copy(raster.dots, 46 * paperWidthDots);

  // Row 3 (y=78..104): calibrated dot-gain LUT gradient, serpentine F-S.
  const tonedDithered = ditherSerpentineFloydSteinberg(applyToneLut(rawRamp, defaultDotGainLut), rampW, 26);
  tonedDithered.copy(raster.dots, 78 * paperWidthDots);
  return raster;
}

/** Band C: sustained 48-dot solid vs micro-screened bars followed by a 50% carryover probe strip. */
function buildHeatAndSolidBand() {
  const height = 104;
  const raster = blankRaster(height);
  const barWidth = 172;
  const gap = 14;
  const startX = sideInset;
  const specs = [
    { kind: "100" },
    { kind: "93.75" },
    { kind: "87.5" },
  ];
  specs.forEach((spec, idx) => {
    const x0 = startX + idx * (barWidth + gap);
    for (let y = 0; y < 56; y++) {
      for (let x = 0; x < barWidth; x++) {
        let whitePinhole = false;
        if (spec.kind === "93.75") {
          whitePinhole = (y & 3) === 0 && ((x + (y >> 2) * 2) & 3) === 0;
        } else if (spec.kind === "87.5") {
          whitePinhole = (y & 1) === 0 && ((x + (y >> 1) * 2) & 3) === 0;
        }
        raster.dots[y * paperWidthDots + x0 + x] = whitePinhole ? 255 : 0;
      }
    }
    // Immediate 50% checkerboard carryover probe below each bar (y=60..96).
    for (let y = 60; y < 96; y++) {
      for (let x = 0; x < barWidth; x++) {
        raster.dots[y * paperWidthDots + x0 + x] = ((x + y) & 1) === 0 ? 0 : 255;
      }
    }
  });
  return raster;
}

/** Synthetic portrait-like target (sphere + fine strands + flat midtone bars) for deterministic dither A/B. */
function buildSyntheticPortraitTarget(width, height) {
  const raw = new Uint8Array(width * height);
  const cx = width * 0.48;
  const cy = height * 0.44;
  const radius = Math.min(width, height) * 0.34;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let lum = Math.round(215 - (y / height) * 145);
      // Flat midtone probe bars along the bottom 36 rows (left=85, middle=128, right=175).
      if (y >= height - 36) {
        lum = x < width / 3 ? 85 : x < (2 * width) / 3 ? 128 : 175;
      } else {
        const dx = (x - cx) / radius;
        const dy = (y - cy) / radius;
        const dist2 = dx * dx + dy * dy;
        if (dist2 <= 1) {
          const nz = Math.sqrt(1 - dist2);
          const light = Math.max(0, dx * -0.45 + dy * -0.45 + nz * 0.78);
          const specular = Math.pow(Math.max(0, dx * -0.25 + dy * -0.35 + nz * 0.9), 18);
          lum = Math.round(Math.min(255, 22 + light * 195 + specular * 45));
          // Subtle eye/feature contrast bands on the sphere.
          if (Math.abs(dy + 0.12) < 0.08 && (Math.abs(dx + 0.32) < 0.11 || Math.abs(dx - 0.24) < 0.11)) {
            lum = Math.max(15, lum - 110);
          }
        } else if (y < height * 0.22) {
          // Fine hair-like high-frequency lines in upper backdrop.
          lum = Math.round(135 + 40 * Math.sin(x * 0.45 + y * 0.12));
        }
      }
      raw[y * width + x] = Math.max(0, Math.min(255, lum));
    }
  }
  return raw;
}

function ditherLegacyUnidirectionalFS(data, width, height) {
  const levels = Float32Array.from(data);
  const out = Buffer.alloc(width * height, 255);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const idx = row * width + col;
      const dot = levels[idx] < 128 ? 0 : 255;
      const err = levels[idx] - dot;
      out[idx] = dot;
      if (col + 1 < width) levels[idx + 1] += (err * 7) / 16;
      if (row + 1 < height) {
        if (col > 0) levels[idx + width - 1] += (err * 3) / 16;
        levels[idx + width] += (err * 5) / 16;
        if (col + 1 < width) levels[idx + width + 1] += err / 16;
      }
    }
  }
  return out;
}

function ditherAtkinson(data, width, height) {
  const levels = Float32Array.from(data);
  const out = Buffer.alloc(width * height, 255);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const idx = row * width + col;
      const dot = levels[idx] < 128 ? 0 : 255;
      const share = (levels[idx] - dot) / 8;
      out[idx] = dot;
      if (col + 1 < width) levels[idx + 1] += share;
      if (col + 2 < width) levels[idx + 2] += share;
      if (row + 1 < height) {
        if (col > 0) levels[idx + width - 1] += share;
        levels[idx + width] += share;
        if (col + 1 < width) levels[idx + width + 1] += share;
      }
      if (row + 2 < height) levels[idx + 2 * width] += share;
    }
  }
  return out;
}

function ditherSerpentineStucki(data, width, height) {
  const levels = Float32Array.from(data);
  const out = Buffer.alloc(width * height, 255);
  for (let row = 0; row < height; row++) {
    const rev = (row & 1) === 1;
    const dir = rev ? -1 : 1;
    const start = rev ? width - 1 : 0;
    const end = rev ? -1 : width;
    for (let col = start; col !== end; col += dir) {
      const idx = row * width + col;
      const dot = levels[idx] < 128 ? 0 : 255;
      const err = (levels[idx] - dot) / 42;
      out[idx] = dot;
      const add = (rOff, cOff, w) => {
        const r = row + rOff;
        const c = col + cOff * dir;
        if (r < height && c >= 0 && c < width) levels[r * width + c] += err * w;
      };
      add(0, 1, 8);
      add(0, 2, 4);
      add(1, -2, 2);
      add(1, -1, 4);
      add(1, 0, 8);
      add(1, 1, 4);
      add(1, 2, 2);
      add(2, -2, 1);
      add(2, -1, 2);
      add(2, 0, 4);
      add(2, 1, 2);
      add(2, 2, 1);
    }
  }
  return out;
}

function blitTile(dest, tile, tileW, tileH, x0, y0) {
  for (let y = 0; y < tileH; y++) {
    tile.copy(dest.dots, (y0 + y) * paperWidthDots + x0, y * tileW, (y + 1) * tileW);
  }
}

async function buildDitherTournamentBand() {
  const tileW = 264;
  const tileH = 196;
  const raw = buildSyntheticPortraitTarget(tileW, tileH);

  // Legacy path: Sharp normalise() + unidirectional F-S.
  const legacyNorm = await sharp(raw, { raw: { width: tileW, height: tileH, channels: 1 } })
    .toColorspace("b-w")
    .normalise()
    .raw()
    .toBuffer();
  const legacyTile = ditherLegacyUnidirectionalFS(legacyNorm, tileW, tileH);

  // Calibrated shared preprocessing: mild sharpen + reciprocal dot-gain LUT (identical input across candidates).
  const sharpened = await sharp(raw, { raw: { width: tileW, height: tileH, channels: 1 } })
    .toColorspace("b-w")
    .sharpen({
      sigma: thermalPhotoProfile.sharpenSigma,
      m1: thermalPhotoProfile.sharpenFlat,
      m2: thermalPhotoProfile.sharpenJagged,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(sharpened.info.channels, 1, "expected 1-channel sharpened calibration target");
  const toned = applyToneLut(sharpened.data, defaultDotGainLut);

  const serpFsFull = ditherSerpentineFloydSteinberg(toned, tileW, tileH, tileW);
  const atkinsonTile = ditherAtkinson(toned, tileW, tileH);
  const stuckiTile = ditherSerpentineStucki(toned, tileW, tileH);

  const row1Label = await renderDrawnElementsForCalibration(
    [
      {
        type: "row",
        children: [
          { type: "caption", text: "1) Legacy norm+FS" },
          { type: "caption", text: "2) Default LUT+SerpFS" },
        ],
      },
    ],
    blackBelowLuminance,
    invertedBlackBelowLuminance,
  );
  const row1 = blankRaster(tileH);
  blitTile(row1, legacyTile, tileW, tileH, sideInset, 0);
  blitTile(row1, serpFsFull, tileW, tileH, sideInset + tileW + 16, 0);

  const row2Label = await renderDrawnElementsForCalibration(
    [
      {
        type: "row",
        children: [
          { type: "caption", text: "3) LUT+Atkinson" },
          { type: "caption", text: "4) LUT+SerpStucki" },
        ],
      },
    ],
    blackBelowLuminance,
    invertedBlackBelowLuminance,
  );
  const row2 = blankRaster(tileH);
  blitTile(row2, atkinsonTile, tileW, tileH, sideInset, 0);
  blitTile(row2, stuckiTile, tileW, tileH, sideInset + tileW + 16, 0);

  return [row1Label, row1, row2Label, row2];
}

/** Band E: 1-4 dot lines, alternating 1-dot pattern, and 4/5/6-dot QR targets with 4-module quiet zones. */
function buildGeometryAndQrBand() {
  const height = 216;
  const raster = blankRaster(height);
  // 1-4 dot horizontal bars.
  let y = 2;
  for (const thickness of [1, 2, 3, 4]) {
    fillRect(raster, sideInset, y, sideInset + 220, y + thickness, 0);
    y += thickness + 8;
  }
  // 1-4 dot vertical bars + alternating 1-dot vertical stripes.
  let vx = sideInset + 240;
  for (const thickness of [1, 2, 3, 4]) {
    fillRect(raster, vx, 2, vx + thickness, 46, 0);
    vx += thickness + 10;
  }
  for (let x = sideInset + 310; x < sideInset + contentWidth; x += 2) {
    fillRect(raster, x, 2, x + 1, 22, 0);
  }
  for (let row = 28; row < 46; row += 2) {
    fillRect(raster, sideInset + 310, row, sideInset + contentWidth, row + 1, 0);
  }

  // Three QR targets at 4, 5, and 6 dots/module (explicit 4-module white quiet zone).
  const modules = QRCode.create([{ data: "https://receipty.sh", mode: "byte" }], { errorCorrectionLevel: "M" }).modules;
  const quiet = 4;
  let qx = sideInset;
  for (const modDots of [4, 5, 6]) {
    const total = (modules.size + quiet * 2) * modDots;
    const top = 60;
    for (let r = 0; r < modules.size; r++) {
      for (let c = 0; c < modules.size; c++) {
        if (!modules.get(r, c)) continue;
        fillRect(
          raster,
          qx + (quiet + c) * modDots,
          top + (quiet + r) * modDots,
          qx + (quiet + c + 1) * modDots,
          top + (quiet + r + 1) * modDots,
          0,
        );
      }
    }
    qx += total + 14;
  }
  return raster;
}

async function main() {
  const outArgIndex = process.argv.indexOf("--out");
  const outDir = resolve(outArgIndex >= 0 && process.argv[outArgIndex + 1] ? process.argv[outArgIndex + 1] : ".calibration");
  await mkdir(outDir, { recursive: true });

  const header = await renderDrawnElementsForCalibration(
    [
      { type: "heading", text: "RP326 CALIBRATION", style: "ribbon", size: "small", align: "center" },
      { type: "caption", text: `Profile ${profileId} · 576 dots (72 mm)`, align: "center" },
      { type: "divider", style: "solid" },
      { type: "caption", text: "A. TONE WEDGE (raw 0-100%, raw ramp, LUT ramp)" },
    ],
    blackBelowLuminance,
    invertedBlackBelowLuminance,
  );

  const bandA = buildToneWedgeBand();

  const bandBLabel = await renderDrawnElementsForCalibration(
    [
      { type: "divider", style: "dashed" },
      { type: "caption", text: "B. POLARITY TYPE SWEEP (normal vs inv T=80/96/112/128/160)" },
      { type: "heading", text: "Receipty a e 6 8 9", size: "medium" },
      { type: "text", text: "Normal 26: Receipty a e 6 8 9" },
      { type: "caption", text: "Normal 21: Receipty a e 6 8 9" },
    ],
    blackBelowLuminance,
    invertedBlackBelowLuminance,
  );

  const invSweeps = [];
  for (const threshold of [80, 96, 112, 128, 160]) {
    invSweeps.push(
      await renderDrawnElementsForCalibration(
        [
          { type: "text", style: "inverted", text: `Inv T=${threshold}: Receipty a e 6 8 9` },
          ...(threshold === invertedBlackBelowLuminance
            ? [
                { type: "tag", style: "solid", text: `SOLID TAG T=${threshold} a e 6 8 9` },
                { type: "heading", style: "ribbon", size: "small", text: `RIBBON T=${threshold}` },
              ]
            : []),
        ],
        blackBelowLuminance,
        threshold,
      ),
    );
  }

  const bandCLabel = await renderDrawnElementsForCalibration(
    [
      { type: "divider", style: "dashed" },
      { type: "caption", text: "C. SOLID FILL HEAT & CARRYOVER (100% / 93.75% / 87.5%)" },
    ],
    blackBelowLuminance,
    invertedBlackBelowLuminance,
  );
  const bandC = buildHeatAndSolidBand();

  const bandDLabel = await renderDrawnElementsForCalibration(
    [
      { type: "divider", style: "dashed" },
      { type: "caption", text: "D. DITHER TOURNAMENT (identical preprocessed input)" },
    ],
    blackBelowLuminance,
    invertedBlackBelowLuminance,
  );
  const bandDParts = await buildDitherTournamentBand();

  const bandELabel = await renderDrawnElementsForCalibration(
    [
      { type: "divider", style: "dashed" },
      { type: "caption", text: "E. GEOMETRY, CHECKBOXES, QR (4/5/6 dot), & EMOJI" },
      {
        type: "list",
        style: "checkbox",
        items: [
          { text: "Vector checkbox unchecked (pen test)", done: false },
          { text: "Vector checkbox checked · wrapped multi-line item alignment test", done: true },
        ],
      },
      { type: "text", text: "Emoji: 🌻 🎉 ❤️ ☕️ 🔥 ⭐ 👍🏽 1️⃣ 👨‍👩‍👧‍👦 🇺🇸" },
      { type: "heading", style: "inverted", size: "small", align: "center", text: "Inv: 🎉 ❤️ ☕️ 1️⃣ 👍🏽" },
    ],
    blackBelowLuminance,
    invertedBlackBelowLuminance,
  );
  const bandE = buildGeometryAndQrBand();

  const slip = concatRasters([
    header,
    bandA,
    bandBLabel,
    ...invSweeps,
    bandCLabel,
    bandC,
    bandDLabel,
    ...bandDParts,
    bandELabel,
    bandE,
  ]);

  const escpos = encodeEscpos(slip);
  const png = await encodePng(slip);

  // Self-verify ESC/POS round-trip through the virtual printer interpreter.
  const virtual = await renderPaper(escpos);
  assert.equal(virtual.feeds, 5, "expected 5 line feeds before cutter");
  assert.deepEqual(virtual.cuts, [slip.heightDots + 150], "expected cut after raster + 150-dot feed");
  const decoded = await sharp(virtual.png).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.equal(decoded.info.width, paperWidthDots);
  for (let i = 0; i < slip.dots.length; i++) {
    assert.equal(decoded.data[i], slip.dots[i], `ESC/POS raster mismatch at dot ${i}`);
  }

  const pngPath = join(outDir, "calibration.png");
  const escposPath = join(outDir, "calibration.escpos");
  await writeFile(pngPath, png);
  await writeFile(escposPath, escpos);
  console.log(
    `Calibration strip ready (${slip.widthDots}×${slip.heightDots} dots, ${Math.round(slip.heightDots / 8)} mm raster, ${escpos.length} ESC/POS bytes):`,
  );
  console.log(`  PNG:    ${pngPath}`);
  console.log(`  ESCPOS: ${escposPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
