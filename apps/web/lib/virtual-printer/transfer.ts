export function downloadLength(headers: Headers) {
  const type = headers.get("content-type");
  const encoding = headers.get("content-encoding")?.toLowerCase();
  if (type !== "application/octet-stream" || headers.has("transfer-encoding") ||
      (encoding !== undefined && encoding !== "identity") || !headers.get("x-printswarm-lease"))
    throw new Error("Invalid download headers for the ESP32");
  const declared = headers.get("x-printswarm-bytes");
  const httpLength = headers.get("content-length");
  const digits = /^\d{1,10}$/;
  if ((declared && !digits.test(declared)) || (httpLength !== null && !digits.test(httpLength)))
    throw new Error("Invalid receipt byte count");
  const length = Number(declared || httpLength);
  if (length < 1 || length > 2147483647 || (httpLength !== null && Number(httpLength) !== length))
    throw new Error("Missing or conflicting receipt byte count");
  return length;
}

// A USB write starts only after the firmware fills the next whole transfer.
export async function acceptTransfer(stream: ReadableStream<Uint8Array>, length: number, disconnectAfter = Infinity) {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  let accepted = 0;
  let filled = 0;
  let block = Buffer.alloc(Math.min(1024, length));
  try {
    while (accepted < length && accepted < disconnectAfter) {
      const { done, value } = await reader.read();
      if (done) break;
      let offset = 0;
      while (offset < value.length && accepted < length && accepted < disconnectAfter) {
        const count = Math.min(block.length - filled, value.length - offset);
        block.set(value.subarray(offset, offset + count), filled);
        offset += count;
        filled += count;
        if (filled === block.length) {
          chunks.push(block);
          accepted += filled;
          filled = 0;
          block = Buffer.alloc(Math.min(1024, length - accepted));
        }
      }
    }
    return { bytes: Buffer.concat(chunks), complete: accepted === length, error: accepted === length ? null : "Transfer interrupted" };
  } catch {
    return { bytes: Buffer.concat(chunks), complete: false, error: "Download stream disconnected" };
  } finally {
    reader.releaseLock();
    if (!stream.locked) await stream.cancel().catch(() => undefined); // The source can already be errored.
  }
}
