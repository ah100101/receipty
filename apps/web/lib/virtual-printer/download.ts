// Use the same HTTP/1.0 request framing as HTTPClient.useHTTP10(true).
// Keeping the raw body also preserves Content-Encoding and early EOF.
import net from "node:net";
import tls from "node:tls";
import { Readable } from "node:stream";

export async function downloadLikeBoard(origin: string, body: object, token: string, accessHeaders: Record<string, string>) {
  const url = new URL(origin);
  const secure = url.protocol === "https:";
  if (!secure && (url.protocol !== "http:" || url.hostname !== "localhost")) throw new Error("Device download requires a trusted origin");
  for (const credential of [token, ...Object.entries(accessHeaders).flat()])
    if (/[\r\n]/.test(credential)) throw new Error("Invalid HTTP credential");
  const socket = secure
    ? tls.connect({ host: url.hostname, port: Number(url.port || 443), servername: url.hostname, ALPNProtocols: ["http/1.1"] })
    : net.connect({ host: url.hostname, port: Number(url.port || 80) });
  const data = JSON.stringify(body);
  const headers = ["POST /api/device/download HTTP/1.0", "Host: " + url.host, "Authorization: Bearer " + token,
    "Content-Type: application/json", "Accept-Encoding: identity", "Connection: close", "Content-Length: " + Buffer.byteLength(data)];
  for (const [name, value] of Object.entries(accessHeaders)) headers.push(name + ": " + value);
  socket.setTimeout(10000, () => socket.destroy(new Error("Device download timed out")));
  const source = socket[Symbol.asyncIterator]();
  try {
    socket.write(headers.join("\r\n") + "\r\n\r\n" + data);
    let prefix = Buffer.alloc(0);
    let boundary = -1;
    while (boundary < 0) {
      const read = await source.next();
      if (read.done) throw new Error("Download ended before HTTP headers");
      prefix = Buffer.concat([prefix, read.value]);
      boundary = prefix.indexOf("\r\n\r\n");
      if ((boundary < 0 ? prefix.length : boundary) > 32768) throw new Error("Download headers exceed 32 KiB");
    }
    const [line, ...fields] = prefix.subarray(0, boundary).toString("latin1").split("\r\n");
    const status = /^HTTP\/1\.[01] (\d{3})\b/.exec(line);
    if (!status) throw new Error("Invalid download HTTP status");
    const responseHeaders = new Headers();
    for (const field of fields) {
      const i = field.indexOf(":");
      if (i <= 0) throw new Error("Invalid download HTTP header");
      responseHeaders.append(field.slice(0, i), field.slice(i + 1).trim());
    }
    if (Number(status[1]) !== 200) {
      socket.destroy();
      return new Response(null, { status: Number(status[1]), headers: responseHeaders });
    }
    async function* contents() {
      try {
        yield prefix.subarray(boundary + 4);
        for (let item = await source.next(); !item.done; item = await source.next()) yield item.value;
      } finally { socket.destroy(); }
    }
    const stream = Readable.toWeb(Readable.from(contents(), { objectMode: false })) as ReadableStream<Uint8Array>;
    return new Response(stream, { headers: responseHeaders });
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
