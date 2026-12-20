export const paperWidthDots = 576;
export const blackBelowLuminance = 160;
export const invertedBlackBelowLuminance = 96;

export const thermalPhotoProfile = {
  sharpenSigma: 0.8,
  sharpenFlat: 0.5,
  sharpenJagged: 1.5,
  dotGainGamma: 1.45,
} as const;

export type InvertedRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * Builds a 256-entry thermal dot-gain compensation LUT.
 * Reciprocal gamma (`1 / gamma`) lifts midtones/shadows so thermal dot bloom
 * does not crush dark detail while preserving exact `0 -> 0` and `255 -> 255` endpoints.
 */
export function buildDotGainLut(gamma: number): Uint8Array {
  const lut = new Uint8Array(256);
  const exponent = 1 / gamma;
  lut[0] = 0;
  for (let v = 1; v < 255; v++) {
    lut[v] = Math.round(255 * Math.pow(v / 255, exponent));
  }
  lut[255] = 255;
  return lut;
}

export const defaultDotGainLut = buildDotGainLut(thermalPhotoProfile.dotGainGamma);

export function applyToneLut(data: Uint8Array, lut: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = lut[data[i]];
  }
  return out;
}

export function isStrictlyBiLevel(data: Uint8Array): boolean {
  for (let i = 0; i < data.length; i++) {
    if (data[i] > 10 && data[i] < 245) return false;
  }
  return true;
}

/**
 * Two-pass O(pixels) polarity-aware thresholding for 1-channel greyscale buffers.
 * Inverted regions are binarized first at `invertedThreshold`; the subsequent whole-buffer pass
 * leaves already-binary `0` and `255` dots untouched.
 */
export function thresholdGreyscaleWithPolarity(
  data: Uint8Array,
  width: number,
  height: number,
  invertedRects: readonly InvertedRect[],
  normalThreshold = blackBelowLuminance,
  invertedThreshold = invertedBlackBelowLuminance,
): Buffer {
  const out = Buffer.from(data);
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  for (const rect of invertedRects) {
    const x0 = clamp(Math.round(rect.left), 0, width);
    const x1 = clamp(Math.round(rect.left + rect.width), x0, width);
    const y0 = clamp(Math.round(rect.top), 0, height);
    const y1 = clamp(Math.round(rect.top + rect.height), y0, height);
    for (let y = y0; y < y1; y++) {
      const rowOffset = y * width;
      for (let x = x0; x < x1; x++) {
        const index = rowOffset + x;
        out[index] = out[index] < invertedThreshold ? 0 : 255;
      }
    }
  }
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i] < normalThreshold ? 0 : 255;
  }
  return out;
}

export function thresholdGreyscale(
  data: Uint8Array,
  width: number,
  height: number,
  threshold = blackBelowLuminance,
  paperWidth = paperWidthDots,
): Buffer {
  const dots = Buffer.alloc(paperWidth * height, 255);
  const left = Math.floor((paperWidth - width) / 2);
  for (let row = 0; row < height; row++) {
    const srcOffset = row * width;
    const dstOffset = row * paperWidth + left;
    for (let column = 0; column < width; column++) {
      dots[dstOffset + column] = data[srcOffset + column] < threshold ? 0 : 255;
    }
  }
  return dots;
}

/**
 * Rolling-row serpentine Floyd–Steinberg error diffusion (O(width) memory).
 * Alternates scan direction on odd rows to avoid directional worm artifacts.
 */
export function ditherSerpentineFloydSteinberg(
  data: Uint8Array,
  width: number,
  height: number,
  paperWidth = paperWidthDots,
): Buffer {
  const dots = Buffer.alloc(paperWidth * height, 255);
  if (width <= 0 || height <= 0) return dots;
  const left = Math.floor((paperWidth - width) / 2);
  let currentErrors = new Float32Array(width);
  let nextErrors = new Float32Array(width);

  for (let row = 0; row < height; row++) {
    const reverse = (row & 1) === 1;
    const dir = reverse ? -1 : 1;
    const start = reverse ? width - 1 : 0;
    const end = reverse ? -1 : width;
    const srcOffset = row * width;
    const dstOffset = row * paperWidth + left;

    for (let column = start; column !== end; column += dir) {
      const adjusted = data[srcOffset + column] + currentErrors[column];
      const dot = adjusted < 128 ? 0 : 255;
      const error = adjusted - dot;
      dots[dstOffset + column] = dot;

      const forward = column + dir;
      if (forward >= 0 && forward < width) {
        currentErrors[forward] += (error * 7) / 16;
      }
      if (row + 1 < height) {
        const back = column - dir;
        if (back >= 0 && back < width) {
          nextErrors[back] += (error * 3) / 16;
        }
        nextErrors[column] += (error * 5) / 16;
        if (forward >= 0 && forward < width) {
          nextErrors[forward] += error / 16;
        }
      }
    }

    const swap = currentErrors;
    currentErrors = nextErrors;
    nextErrors = swap;
    nextErrors.fill(0);
  }

  return dots;
}
