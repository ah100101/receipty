import sharp from "sharp";

const paperWidth = 576;
const nativeLineHeight = 30;

export async function renderPaper(bytes: Buffer) {
  const layers: { left: number, top: number, input: Buffer }[] = [];
  const cuts: number[] = [];
  let feeds = 0;
  let height = 0;
  let offset = 0;
  let text = "";

  function advance(rows: number) {
    height += rows;
    if (height > 32768) throw new Error("Receipt preview exceeds 32768 rows");
  }
  function finishLine() {
    if (text) {
      const escaped = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      layers.push({ left: 0, top: height, input: Buffer.from(
        `<svg width="576" height="30"><text xml:space="preserve" y="22" font-family="monospace" font-size="20">${escaped}</text></svg>`) });
      text = "";
    }
    advance(nativeLineHeight);
  }

  while (offset < bytes.length) {
    const start = offset;
    const command = bytes[offset++];
    if (command === 0x1b && bytes[offset] === 0x40) {
      offset++;
    } else if (command === 10) {
      feeds++;
      finishLine();
    } else if (command >= 32 && command <= 126) {
      if (text.length === 48) finishLine();
      text += String.fromCharCode(command);
    } else if (command === 0x1d && bytes[offset] === 0x56 && bytes[offset + 1] === 0) {
      if (text) finishLine();
      cuts.push(height);
      offset += 2;
    } else if (command === 0x1d && bytes.subarray(offset, offset + 3).equals(Buffer.from([0x76, 0x30, 0]))) {
      if (offset + 7 > bytes.length) throw new Error(`Incomplete raster header at byte ${start}`);
      const stride = bytes.readUInt16LE(offset + 3);
      const rows = bytes.readUInt16LE(offset + 5);
      offset += 7;
      const size = stride * rows;
      if (!size || stride * 8 > paperWidth || offset + size > bytes.length) throw new Error(`Invalid raster dimensions or incomplete pixels at byte ${start}`);
      if (text) finishLine();
      const top = height;
      advance(rows);
      const pixels = Buffer.alloc(size * 8);
      for (let i = 0; i < pixels.length; i++) pixels[i] = bytes[offset + (i >> 3)] & (128 >> (i % 8)) ? 0 : 255;
      layers.push({ top, left: 0, input: await sharp(pixels, { raw: { width: stride * 8, height: rows, channels: 1 } }).png().toBuffer() });
      offset += size;
    } else {
      throw new Error(`Unsupported ESC/POS command at byte ${start}`);
    }
  }
  if (text) finishLine();
  const png = await sharp({ create: { width: paperWidth, height: Math.max(height, 1), channels: 3, background: "white" } })
    .composite(layers).png().toBuffer();
  return { png, cuts, feeds, height };
}
