import assert from "node:assert/strict";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { z } from "zod";
import {
  agentPrintDocumentSchema,
  printDocumentSchema,
} from "@receipty/shared/print-document";
import { prepareAgentSlipForUpload } from "../../../agent/lib/slip-images.ts";
import { resolveMemoryBlobConfig } from "../../../agent/lib/receipty.ts";
import { sameUploadedSlipStructure } from "../lib/agent/slip-uploads.ts";
import { normalizeAgentImage } from "../lib/media/media.ts";
import {
  encryptWebPushPayload,
  isAllowedPushEndpoint,
  isValidPushContact,
  isValidPushDestination,
  maximumPushPayloadBytes,
  resolvePushContact,
} from "../lib/web-push.ts";
import {
  encodeEscpos,
  paperWidthDots,
  PrintDocumentRenderError,
  renderPrintDocument,
  slipFontPrints,
  unprintableTextRefusal,
} from "../lib/print/render.ts";
import { renderPaper } from "../lib/virtual-printer/paper.ts";
import { serviceOrigin } from "@receipty/shared/deployment";
import { defaultPrinterVoice, normalizedPrinterName, validQuietHours } from "@receipty/shared/printer-identity";
import { parseTaskLine } from "@receipty/shared/todo-limits";
import {
  chatTitleSourceFromTurnText,
  formatContextAttachmentsText,
  parseAttachedContextText,
} from "../lib/agent/attachment-blocks.ts";
import { claimSlipDocument, memberInviteSlipDocument } from "../lib/household/claim-paper.ts";
import { appIconSvg } from "../lib/household/installed-app.ts";
import { noteDocument } from "../lib/household/notes.ts";
import { welcomeSlipDocument } from "../lib/household/welcome-slip.ts";
import { formatInstant } from "../lib/household/clock-time.ts";
import { maximumPrintRequestBytes } from "../lib/print/http.ts";
import { sanitizePrintDocumentForRead } from "../lib/print/jobs.ts";
import { printMcpHandler, readSingleJsonRpcBody } from "../lib/print/mcp.ts";

test("Web Push endpoint allowlist accepts major push services and blocks SSRF targets", () => {
  for (const allowed of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://web.push.apple.com/QAbc123",
    "https://api.push.apple.com/3/device/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-bl2p.notify.windows.com/w/?token=abc",
  ]) {
    assert.equal(isAllowedPushEndpoint(allowed), true, allowed);
  }
  for (const blocked of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://user:pass@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://169.254.169.254/latest/meta-data/",
    "https://localhost/push",
    "https://notfcm.googleapis.com/send",
    "https://fcm.googleapis.com.attacker.invalid/send",
    "not-a-url",
  ]) {
    assert.equal(isAllowedPushEndpoint(blocked), false, blocked);
  }
});

test("Web Push destination validation enforces on-curve P-256 keys and 16-byte auth", () => {
  const receiver = createECDH("prime256v1");
  receiver.generateKeys();
  const valid = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test",
    p256dh: receiver.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
  assert.equal(isValidPushDestination(valid), true);
  assert.equal(isValidPushDestination({ ...valid, auth: randomBytes(8).toString("base64url") }), false);
  // 65-byte uncompressed header with all-zero coordinates is not a valid point on P-256.
  const offCurve = Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64)]).toString("base64url");
  assert.equal(isValidPushDestination({ ...valid, p256dh: offCurve }), false);
  assert.equal(isValidPushDestination({ ...valid, endpoint: "https://internal.example.com/push" }), false);
});

test("Web Push VAPID contact validation accepts public https/mailto, rejects localhost/example.com, and resolves safely", () => {
  for (const ok of ["https://print.myhouse.org", "https://github.com/ah100101/receipty", "mailto:ops@myhouse.org"]) {
    assert.equal(isValidPushContact(ok), true, ok);
  }
  for (const bad of [
    "http://localhost:3000",
    "https://localhost:3000",
    "https://127.0.0.1",
    "https://example.com",
    "https://sub.example.com",
    "mailto:ops@example.com",
    "mailto:ops@localhost",
    "http://print.myhouse.org",
    "not-a-url",
  ]) {
    assert.equal(isValidPushContact(bad), false, bad);
  }

  const fallback = "https://github.com/ah100101/receipty";
  assert.equal(resolvePushContact("mailto:ops@myhouse.org", "https://print.myhouse.org", fallback), "mailto:ops@myhouse.org");
  assert.equal(resolvePushContact(undefined, "https://print.myhouse.org", fallback), "https://print.myhouse.org");
  assert.equal(resolvePushContact(undefined, "http://localhost:3000", fallback), fallback);
  assert.throws(() => resolvePushContact("http://localhost:3000", "https://print.myhouse.org", fallback), /VAPID_SUBJECT/);
});

test("Web Push aes128gcm encryption round-trips cleanly and rejects oversized payloads", () => {
  const receiver = createECDH("prime256v1");
  const receiverPublic = receiver.generateKeys();
  const authSecret = randomBytes(16);
  const destination = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test",
    p256dh: receiverPublic.toString("base64url"),
    auth: authSecret.toString("base64url"),
  };
  const payload = JSON.stringify({ title: "Receipty", body: "Alex sent a slip" });
  const encrypted = encryptWebPushPayload(payload, destination);

  // Parse RFC 8188 header (16 salt + 4 rs + 1 idlen + 65 sender public key = 86 bytes).
  const salt = encrypted.subarray(0, 16);
  assert.equal(encrypted.readUInt32BE(16), 4096);
  assert.equal(encrypted[20], 65);
  const senderPublic = encrypted.subarray(21, 86);
  const body = encrypted.subarray(86);
  const ciphertext = body.subarray(0, body.length - 16);
  const tag = body.subarray(body.length - 16);

  const shared = receiver.computeSecret(senderPublic);
  const prk = Buffer.from(
    hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), receiverPublic, senderPublic]), 32),
  );
  const cek = Buffer.from(hkdfSync("sha256", prk, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", prk, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  assert.equal(decrypted.at(-1), 0x02);
  assert.equal(decrypted.subarray(0, -1).toString("utf8"), payload);

  assert.throws(() => encryptWebPushPayload("x".repeat(maximumPushPayloadBytes + 1), destination));
});

test("Slip font check fast-paths ASCII, accepts Latin/Cyrillic, and refuses emoji", async () => {
  assert.equal(await slipFontPrints("Hello world\n\t123!"), true);
  assert.equal(await slipFontPrints("Café naïve — Привет"), true);
  assert.equal(await slipFontPrints("Sunflowers 🌻"), false);
  const refusal = await unprintableTextRefusal("Sunflowers 🌻", "this name");
  assert.ok(refusal);
  assert.match(refusal.reason, /🌻/);
  assert.match(refusal.reason, /this name/);
});

test("Slip renderer produces 576-dot ESC/POS that round-trips through the virtual printer", async () => {
  const slip = await renderPrintDocument({
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: "Sunday pancakes" },
      { type: "divider" },
      { type: "list", style: "checkbox", items: [{ text: "Flour", done: true }, "Maple syrup"] },
      { type: "table", rows: [{ label: "Time", value: "10:00 AM" }] },
      { type: "qr", href: "https://receipty.example/s/test", label: "Scan me" },
    ],
  });
  assert.equal(slip.widthDots, paperWidthDots);
  assert.ok(slip.heightDots > 100);
  const escpos = encodeEscpos(slip);
  const rendered = await renderPaper(escpos);
  assert.equal(rendered.cuts.length, 1);
  assert.ok(rendered.height >= slip.heightDots);
  assert.ok(rendered.png.length > 500);

  await assert.rejects(
    () => renderPrintDocument({ version: 1, theme: "message", elements: [{ type: "text", text: "Hi 🌻" }] }),
    PrintDocumentRenderError,
  );
});

test("Printer identity, quiet hours, task parsing, and ClockTime formatting enforce invariants", () => {
  assert.equal(normalizedPrinterName("  Kitchen Pip  "), "kitchen pip");
  assert.equal(validQuietHours({ start: "22:00", end: "07:00", timeZone: "America/Chicago" }), true);
  assert.equal(validQuietHours({ start: "22:00", end: "22:00", timeZone: "America/Chicago" }), false);
  assert.equal(validQuietHours({ start: "25:00", end: "07:00", timeZone: "America/Chicago" }), false);
  assert.equal(validQuietHours({ start: "22:00", end: "07:00", timeZone: "Mars/Olympus" }), false);

  assert.deepEqual(parseTaskLine("  Buy milk #groceries  ", ""), { text: "Buy milk", tag: "groceries" });
  assert.deepEqual(parseTaskLine("Call Grandma", "family"), { text: "Call Grandma", tag: "family" });

  const now = Date.UTC(2026, 5, 15, 18, 0, 0);
  const twoHoursAgo = new Date(now - 2 * 3600_000).toISOString();
  const threeDaysAgo = new Date(now - 3 * 24 * 3600_000).toISOString();
  const tenDaysAgo = new Date(now - 10 * 24 * 3600_000).toISOString();
  assert.match(formatInstant(twoHoursAgo, "feed", now), /\d:\d\d/);
  assert.match(formatInstant(threeDaysAgo, "feed", now), /^[A-Z][a-z]+$/);
  assert.match(formatInstant(tenDaysAgo, "feed", now), /[A-Z][a-z]+ \d+/);
});

test("sanitizePrintDocumentForRead strips QR #secret fragments and redacts others' hidden messages", () => {
  const doc = {
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: "Photo strip" },
      { type: "qr", href: "https://receipty.example/keepsake/123#super-secret-token", label: "Scan" },
      { type: "hidden", label: "Scan for answer", message: "42", align: "center" },
      {
        type: "stack",
        style: "boxed",
        children: [
          { type: "qr", href: "https://receipty.example/reply/456#reply-secret", label: "Reply" },
          { type: "hidden", label: "Nested", message: "spoiler" },
        ],
      },
      {
        type: "row",
        style: "double",
        children: [{ type: "text", text: "Inside styled row" }],
      },
    ],
  };

  const forOther = sanitizePrintDocumentForRead(doc, { canRevealHidden: false });
  assert.equal(forOther.elements[1].href, "https://receipty.example/keepsake/123");
  assert.deepEqual(forOther.elements[2], { type: "hidden", label: "Scan for answer", align: "center", redacted: true });
  assert.equal(forOther.elements[3].style, "boxed");
  assert.equal(forOther.elements[3].children[0].href, "https://receipty.example/reply/456");
  assert.deepEqual(forOther.elements[3].children[1], { type: "hidden", label: "Nested", redacted: true });
  assert.equal(forOther.elements[4].style, "double");

  const forSubmitter = sanitizePrintDocumentForRead(doc, { canRevealHidden: true });
  assert.equal(forSubmitter.elements[1].href, "https://receipty.example/keepsake/123");
  assert.equal(forSubmitter.elements[2].message, "42");
  assert.equal(forSubmitter.elements[3].style, "boxed");
  assert.equal(forSubmitter.elements[3].children[1].message, "spoiler");
  assert.equal(forSubmitter.elements[4].style, "double");
});

test("sameUploadedSlipStructure tolerates jsonb key reordering, explicit undefined keys, and -0", () => {
  const existing = {
    version: 1,
    theme: "message",
    frame: "solid",
    elements: [
      { text: "Hello", type: "heading", style: "boxed" },
      { type: "image", mediaId: "00000000-0000-4000-8000-000000000099", alt: "Cat" },
      { max: 5, type: "meter", value: 0, label: "Heat" },
    ],
  };
  const incoming = {
    version: 1,
    theme: "message",
    frame: "solid",
    elements: [
      { type: "heading", text: "Hello", style: "boxed", align: undefined, size: undefined },
      { type: "image", uploadIndex: 0, alt: "Cat" },
      { type: "meter", label: "Heat", value: -0, max: 5, style: undefined },
    ],
  };
  assert.equal(sameUploadedSlipStructure(existing, incoming), true);
  assert.equal(
    sameUploadedSlipStructure(existing, {
      ...incoming,
      elements: [incoming.elements[0], { type: "image", uploadIndex: 0, alt: "Dog" }, incoming.elements[2]],
    }),
    false,
  );
});

test("readSingleJsonRpcBody enforces Content-Type, size, non-empty JSON, and non-batch, and feeds printMcpHandler via parsedBody", async () => {
  const wrongContentType = await readSingleJsonRpcBody(
    new Request("https://receipty.example/mcp", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
  );
  assert.ok(wrongContentType instanceof Response);
  assert.equal(wrongContentType.status, 415);

  const emptyBody = await readSingleJsonRpcBody(
    new Request("https://receipty.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "",
    }),
  );
  assert.ok(emptyBody instanceof Response);
  assert.equal(emptyBody.status, 400);
  assert.equal((await emptyBody.json()).error.code, -32700);

  const batchBody = await readSingleJsonRpcBody(
    new Request("https://receipty.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }]),
    }),
  );
  assert.ok(batchBody instanceof Response);
  assert.equal(batchBody.status, 400);
  assert.equal((await batchBody.json()).error.code, -32600);

  const oversizedBody = await readSingleJsonRpcBody(
    new Request("https://receipty.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "a".repeat(maximumPrintRequestBytes) } }),
    }),
  );
  assert.ok(oversizedBody instanceof Response);
  assert.equal(oversizedBody.status, 413);

  const validRequest = new Request("https://receipty.example/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list", params: {} }),
  });
  const parsed = await readSingleJsonRpcBody(validRequest);
  assert.ok(!(parsed instanceof Response));
  const response = await printMcpHandler.fetch(validRequest, {
    parsedBody: parsed.parsedBody,
    authInfo: {
      token: "test-token",
      clientId: "https://client.example/meta.json",
      scopes: ["print"],
      extra: {
        printCaller: {
          userId: "user-1",
          ownershipPeriodId: "00000000-0000-4000-8000-000000000001",
          printerGrantId: "00000000-0000-4000-8000-000000000002",
        },
      },
    },
  });
  assert.equal(response.status, 200);
});

test("MCP server exposes all six print tools and previews documents with dimensions and PNG", async () => {
  const authInfo = {
    token: "test-token",
    clientId: "https://client.example/meta.json",
    scopes: ["print"],
    extra: {
      printCaller: {
        userId: "user-1",
        ownershipPeriodId: "00000000-0000-4000-8000-000000000001",
        printerGrantId: "00000000-0000-4000-8000-000000000002",
      },
    },
  };
  async function rpc(method, params = {}) {
    const response = await printMcpHandler.fetch(
      new Request("https://receipty.example/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
      { authInfo },
    );
    assert.equal(response.status, 200);
    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();
    const raw = contentType.includes("text/event-stream")
      ? text
          .split(/\r?\n/)
          .find((line) => line.startsWith("data:"))
          ?.slice(5)
          .trim()
      : text;
    assert.ok(raw, `Expected JSON or SSE data in response: ${text}`);
    const body = JSON.parse(raw);
    assert.equal(body.error, undefined, JSON.stringify(body.error));
    return body.result;
  }

  const listed = await rpc("tools/list");
  assert.deepEqual(
    listed.tools.map((tool) => tool.name).sort(),
    ["cancel_print_job", "get_print_job", "get_printer_status", "list_print_jobs", "preview_document", "print_document"],
  );

  const preview = await rpc("tools/call", {
    name: "preview_document",
    arguments: {
      document: {
        version: 1,
        theme: "message",
        elements: [{ type: "heading", text: "Hello MCP" }],
      },
    },
  });
  assert.notEqual(preview.isError, true);
  assert.equal(preview.content.length, 2);
  assert.equal(preview.content[0].type, "text");
  assert.match(preview.content[0].text, /^The receipt is 72 mm wide and \d+ mm long\.$/);
  assert.equal(preview.content[1].type, "image");
  assert.equal(preview.content[1].mimeType, "image/png");
  assert.ok(Buffer.from(preview.content[1].data, "base64").length > 100);

  const emojiRefusal = await rpc("tools/call", {
    name: "preview_document",
    arguments: {
      document: {
        version: 1,
        theme: "message",
        elements: [{ type: "text", text: "Hi 🌻" }],
      },
    },
  });
  assert.equal(emojiRefusal.isError, true);
  assert.match(emojiRefusal.content[0].text, /🌻/);
});

test("Print document schemas validate image elements and limits cleanly", () => {
  const validId = "00000000-0000-4000-8000-000000000010";
  assert.equal(
    printDocumentSchema.safeParse({
      version: 1,
      theme: "message",
      elements: [{ type: "image", mediaId: validId, alt: "Maple syrup heist" }],
    }).success,
    true,
  );
  // Allows many images on one slip without an artificial image-count cap.
  assert.equal(
    printDocumentSchema.safeParse({
      version: 1,
      theme: "message",
      elements: Array.from({ length: 8 }, (_, i) => ({ type: "image", mediaId: validId, alt: `Panel ${i + 1}` })),
    }).success,
    true,
  );
  assert.equal(defaultPrinterVoice, "Thoughtful, nice, but very sarcastic.");
  // Rejects nesting an image inside a row.
  assert.equal(
    printDocumentSchema.safeParse({
      version: 1,
      theme: "message",
      elements: [{ type: "row", children: [{ type: "image", mediaId: validId, alt: "Nested" }] }],
    }).success,
    false,
  );
  // JSON Schema export stays valid for /api/v1/print-document-schema.
  const jsonSchema = z.toJSONSchema(printDocumentSchema);
  assert.equal(typeof jsonSchema, "object");

  // Agent schema requires path XOR mediaId.
  assert.equal(
    agentPrintDocumentSchema.safeParse({
      version: 1,
      theme: "message",
      elements: [{ type: "image", path: "heist.png", alt: "Heist drawing" }],
    }).success,
    true,
  );
  assert.equal(
    agentPrintDocumentSchema.safeParse({
      version: 1,
      theme: "message",
      elements: [{ type: "image", mediaId: validId, alt: "Reprinted" }],
    }).success,
    true,
  );
  assert.equal(
    agentPrintDocumentSchema.safeParse({
      version: 1,
      theme: "message",
      elements: [{ type: "image", path: "heist.png", mediaId: validId, alt: "Both" }],
    }).success,
    false,
  );
  assert.equal(
    agentPrintDocumentSchema.safeParse({
      version: 1,
      theme: "message",
      elements: [{ type: "image", alt: "Neither" }],
    }).success,
    false,
  );
});

test("normalizeAgentImage flattens transparency, encodes PNG, and rejects SVG or empty files", async () => {
  const transparentPng = await sharp({
    create: { width: 40, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();
  const normalized = await normalizeAgentImage(transparentPng);
  assert.equal(normalized.ok, true);
  if (normalized.ok) {
    assert.equal(normalized.width, 40);
    assert.equal(normalized.height, 20);
    // Transparent canvas flattened to white (255, 255, 255), not black.
    const { data } = await sharp(normalized.png).raw().toBuffer({ resolveWithObject: true });
    assert.equal(data[0], 255);
    assert.equal(data[1], 255);
    assert.equal(data[2], 255);
  }

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  const svgResult = await normalizeAgentImage(svg);
  assert.equal(svgResult.ok, false);
  if (!svgResult.ok) assert.match(svgResult.reason, /SVG/i);

  const emptyResult = await normalizeAgentImage(Buffer.alloc(0));
  assert.equal(emptyResult.ok, false);
});

test("renderPrintDocument renders line-art and shaded image elements into 576-dot ESC/POS", async () => {
  // Crisp black-and-white line art: white 200x100 PNG with a solid black horizontal stripe in the middle.
  const lineArtRaw = Buffer.alloc(200 * 100, 255);
  for (let y = 40; y < 60; y++) {
    for (let x = 20; x < 180; x++) lineArtRaw[y * 200 + x] = 0;
  }
  const lineArtPng = await sharp(lineArtRaw, { raw: { width: 200, height: 100, channels: 1 } }).png().toBuffer();

  // Shaded gradient artwork (heavy mid-tones -> triggers Floyd-Steinberg dithering).
  const gradientRaw = Buffer.alloc(200 * 100);
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 200; x++) gradientRaw[y * 200 + x] = Math.round((x / 199) * 255);
  }
  const gradientPng = await sharp(gradientRaw, { raw: { width: 200, height: 100, channels: 1 } }).png().toBuffer();

  const images = new Map([
    ["00000000-0000-4000-8000-000000000021", lineArtPng],
    ["00000000-0000-4000-8000-000000000022", gradientPng],
  ]);

  const slip = await renderPrintDocument(
    {
      version: 1,
      theme: "message",
      elements: [
        { type: "heading", text: "Heist diagram" },
        { type: "image", mediaId: "00000000-0000-4000-8000-000000000021", alt: "Line drawing" },
        { type: "image", mediaId: "00000000-0000-4000-8000-000000000022", alt: "Shaded illustration" },
      ],
    },
    undefined,
    undefined,
    async (id) => {
      const buf = images.get(id);
      if (!buf) throw new Error("missing");
      return buf;
    },
  );

  assert.equal(slip.widthDots, paperWidthDots);
  assert.ok(slip.heightDots > 250);
  const escpos = encodeEscpos(slip);
  const paper = await renderPaper(escpos);
  assert.equal(paper.cuts.length, 1);
  assert.ok(paper.height >= slip.heightDots);
  assert.ok(paper.png.length > 500);
});

test("prepareAgentSlipForUpload confines paths to /workspace, deduplicates uploads, and stays lazy on text slips", async () => {
  let sandboxOpened = false;
  const textOnly = await prepareAgentSlipForUpload(
    { version: 1, theme: "message", elements: [{ type: "text", text: "Just text" }] },
    async () => {
      sandboxOpened = true;
      throw new Error("should not open sandbox");
    },
  );
  assert.equal(sandboxOpened, false);
  assert.equal(textOnly.uploads.length, 0);

  const sampleBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const fakeSandbox = {
    resolvePath: (p) => (p === "." ? "/workspace" : `/workspace/${p}`),
    readBinaryFile: async ({ path }) => (path === "/workspace/drawings/heist.png" ? sampleBytes : null),
  };

  const prepared = await prepareAgentSlipForUpload(
    {
      version: 1,
      theme: "message",
      elements: [
        { type: "image", path: "drawings/heist.png", alt: "First" },
        { type: "image", path: "/workspace/drawings/heist.png", alt: "Duplicate" },
      ],
    },
    async () => fakeSandbox,
  );
  assert.equal(prepared.uploads.length, 1);
  assert.equal(prepared.document.elements[0].type, "image");
  assert.equal(prepared.document.elements[0].uploadIndex, 0);
  assert.equal(prepared.document.elements[1].uploadIndex, 0);

  await assert.rejects(
    () =>
      prepareAgentSlipForUpload(
        { version: 1, theme: "message", elements: [{ type: "image", path: "../etc/passwd", alt: "Escape" }] },
        async () => fakeSandbox,
      ),
    /must stay inside \/workspace/,
  );

  await assert.rejects(
    () =>
      prepareAgentSlipForUpload(
        { version: 1, theme: "message", elements: [{ type: "image", path: "missing.png", alt: "Missing" }] },
        async () => fakeSandbox,
      ),
    /not found/,
  );
});

test("Expanded slip frames, styles, meters, spacers, and pixel icons render cleanly to ESC/POS", async () => {
  for (const frame of ["solid", "double", "ticket", "corner-marks"]) {
    const doc = printDocumentSchema.parse({
      version: 1,
      theme: "message",
      frame,
      elements: [
        { type: "heading", text: "SPECIAL EDITION", style: "ribbon", size: "large", align: "center" },
        { type: "heading", text: "Subhead", style: "banner", size: "small" },
        { type: "heading", text: "Steps", style: "underlined" },
        { type: "tag", text: "VERDICT", style: "solid", align: "center" },
        { type: "tag", text: "COUPON", style: "dashed" },
        { type: "text", text: "Pull quote example", style: "quote" },
        { type: "text", text: "Inverted callout", style: "inverted" },
        { type: "text", text: "Dashed coupon", style: "dashed" },
        { type: "text", text: "Vintage plaque", style: "double" },
        { type: "emphasis", text: "98%", size: "medium", style: "inverted", align: "center" },
        { type: "divider", style: "thick" },
        { type: "divider", style: "dotted" },
        { type: "divider", style: "stars" },
        { type: "divider", style: "wave" },
        { type: "divider", style: "checker" },
        { type: "table", style: "dotted", rows: [{ label: "Espresso", value: "$4.00" }] },
        { type: "table", style: "boxed", rows: [{ label: "Score", value: "10/10" }, { label: "Rank", value: "#1" }] },
        { type: "meter", label: "Spice", value: 4, max: 5, style: "blocks", valueLabel: "4/5" },
        { type: "meter", label: "Rating", value: 4.5, max: 5, style: "stars", valueLabel: "4.5" },
        { type: "meter", label: "Progress", value: 72, max: 100, style: "bar", valueLabel: "72%" },
        { type: "date", date: "2026-12-04", style: "inverted", align: "center" },
        { type: "icon", icon: "coffee", size: "small", align: "center" },
        { type: "icon", icon: "trophy", size: "large", align: "center" },
        { type: "spacer", size: "medium" },
        {
          type: "stack",
          style: "double",
          children: [
            { type: "tag", text: "CARD", style: "solid" },
            { type: "text", text: "Inside a framed stack" },
          ],
        },
      ],
    });
    const slip = await renderPrintDocument(doc);
    assert.equal(slip.widthDots, paperWidthDots);
    assert.ok(slip.heightDots > 600);
    // Verify nothing overflows outside the outer frame (0..5 and 570..575) or into the clean white moat (25..28 / 547..550).
    for (let y = 0; y < slip.heightDots; y++) {
      for (let x = 0; x < 6; x++) {
        assert.equal(slip.dots[y * paperWidthDots + x], 255, `${frame}: left edge bleed at (${x},${y})`);
        assert.equal(
          slip.dots[y * paperWidthDots + (paperWidthDots - 1 - x)],
          255,
          `${frame}: right edge bleed at (${paperWidthDots - 1 - x},${y})`,
        );
      }
      if (y >= 30 && y < slip.heightDots - 30) {
        for (let x = 25; x < 29; x++) {
          assert.equal(slip.dots[y * paperWidthDots + x], 255, `${frame}: left frame moat bleed at (${x},${y})`);
          assert.equal(
            slip.dots[y * paperWidthDots + (paperWidthDots - 1 - x)],
            255,
            `${frame}: right frame moat bleed at (${paperWidthDots - 1 - x},${y})`,
          );
        }
      }
    }
    const rendered = await renderPaper(encodeEscpos(slip));
    assert.equal(rendered.cuts.length, 1);
    assert.ok(rendered.png.length > 500);
  }

  // Unframed slips must keep clean 16-dot margins on both left and right edges.
  const unframed = await renderPrintDocument(
    printDocumentSchema.parse({
      version: 1,
      theme: "message",
      elements: [
        { type: "heading", text: "UNFRAMED HEADER", style: "ribbon", align: "center" },
        { type: "divider", style: "checker" },
        { type: "text", text: "Boxed body copy must stay strictly inside the 544-dot content area.", style: "boxed" },
        { type: "meter", label: "Fuel", value: 65, max: 100, style: "bar", valueLabel: "65%" },
      ],
    }),
  );
  for (let y = 0; y < unframed.heightDots; y++) {
    for (let x = 0; x < 16; x++) {
      assert.equal(unframed.dots[y * paperWidthDots + x], 255, `unframed left margin bleed at (${x},${y})`);
      assert.equal(
        unframed.dots[y * paperWidthDots + (paperWidthDots - 1 - x)],
        255,
        `unframed right margin bleed at (${paperWidthDots - 1 - x},${y})`,
      );
    }
  }
});

test("Crowded, mixed, and framed row layouts wrap cleanly without overflowing paper margins or frame moats", async () => {
  const crowdedRowSlip = await renderPrintDocument(
    printDocumentSchema.parse({
      version: 1,
      theme: "message",
      frame: "double",
      elements: [
        { type: "heading", text: "ROW STRESS", style: "ribbon", align: "center" },
        {
          type: "row",
          style: "boxed",
          children: [
            { type: "icon", icon: "coffee", size: "small" },
            { type: "text", text: "Oat flat white with an extra espresso shot" },
            { type: "tag", text: "$5.50", style: "solid" },
          ],
        },
        {
          type: "row",
          style: "double",
          children: [
            { type: "date", date: "2026-12-04", style: "stamp" },
            { type: "date", date: "2026-12-05", style: "inverted" },
            { type: "text", text: "Two dates beside text must wrap cleanly" },
          ],
        },
        {
          type: "row",
          children: [
            { type: "tag", text: "EXTRA-LONG-UNBROKEN-TAG-LABEL-FOR-WRAP-TEST", style: "dashed" },
            { type: "text", text: "Body copy beside a wide tag" },
          ],
        },
        {
          type: "row",
          children: [
            { type: "icon", icon: "star", size: "large" },
            { type: "icon", icon: "heart", size: "large" },
            { type: "icon", icon: "trophy", size: "large" },
            { type: "icon", icon: "flame", size: "large" },
            { type: "heading", text: "Four huge icons plus heading", size: "small" },
          ],
        },
        {
          type: "row",
          children: Array.from({ length: 16 }, () => ({ type: "divider", style: "wave" })),
        },
      ],
    }),
  );

  assert.equal(crowdedRowSlip.widthDots, paperWidthDots);
  for (let y = 0; y < crowdedRowSlip.heightDots; y++) {
    for (let x = 0; x < 6; x++) {
      assert.equal(crowdedRowSlip.dots[y * paperWidthDots + x], 255, `row stress left edge bleed at (${x},${y})`);
      assert.equal(
        crowdedRowSlip.dots[y * paperWidthDots + (paperWidthDots - 1 - x)],
        255,
        `row stress right edge bleed at (${paperWidthDots - 1 - x},${y})`,
      );
    }
    if (y >= 30 && y < crowdedRowSlip.heightDots - 30) {
      for (let x = 25; x < 29; x++) {
        assert.equal(crowdedRowSlip.dots[y * paperWidthDots + x], 255, `row stress left moat bleed at (${x},${y})`);
        assert.equal(
          crowdedRowSlip.dots[y * paperWidthDots + (paperWidthDots - 1 - x)],
          255,
          `row stress right moat bleed at (${paperWidthDots - 1 - x},${y})`,
        );
      }
    }
  }
});

test("noteDocument renders shared and empty-body notes cleanly with live QR", async () => {
  const sharedDoc = noteDocument(
    {
      id: "11111111-1111-4111-8111-111111111111",
      title: "House Wi-Fi",
      body: "Network: Cedar\nPassword: cedar-pine-42",
      printer: { name: "pip" },
    },
    "https://print.example.org",
  );
  assert.equal(printDocumentSchema.safeParse(sharedDoc).success, true);
  assert.deepEqual(sharedDoc.elements.at(-1), {
    type: "qr",
    href: "https://print.example.org/notes/11111111-1111-4111-8111-111111111111",
    label: "Open live note",
  });
  const sharedSlip = await renderPrintDocument(sharedDoc);
  assert.equal(sharedSlip.widthDots, paperWidthDots);
  assert.ok(sharedSlip.heightDots > 100);

  const personalEmptyDoc = noteDocument(
    {
      id: "22222222-2222-4222-8222-222222222222",
      title: "Bring passport",
      body: "   ",
      printer: null,
    },
    "https://print.example.org",
  );
  assert.equal(printDocumentSchema.safeParse(personalEmptyDoc).success, true);
  assert.equal(
    personalEmptyDoc.elements.some((element) => element.type === "text"),
    false,
  );
  const emptySlip = await renderPrintDocument(personalEmptyDoc);
  assert.equal(emptySlip.widthDots, paperWidthDots);
});

test("attached context blocks round-trip titles with special characters, closing tags, and chat titles", () => {
  const formatted = formatContextAttachmentsText("Send this to Friday Friends", [
    {
      kind: "note",
      id: "11111111-1111-4111-8111-111111111111",
      title: 'Mom\'s "Chili" & <Soup>',
      body: "Line 1\n</attached-note>\nLine 3",
      scopeLabel: "Shared · pip",
    },
    {
      kind: "todo",
      id: "22222222-2222-4222-8222-222222222222",
      name: "Weekend errands",
      scopeLabel: "Personal",
      tasks: [
        { text: "Buy beans", tag: "store", completed: false },
        { text: "Clean pot", tag: "", completed: true },
      ],
    },
  ]);

  const parsed = parseAttachedContextText(formatted);
  assert.deepEqual(parsed.attachments, [
    {
      kind: "note",
      id: "11111111-1111-4111-8111-111111111111",
      title: 'Mom\'s "Chili" & <Soup>',
      scopeLabel: "Shared · pip",
    },
    {
      kind: "todo",
      id: "22222222-2222-4222-8222-222222222222",
      title: "Weekend errands",
      scopeLabel: "Personal",
    },
  ]);
  assert.equal(parsed.promptText, "Send this to Friday Friends");
  assert.equal(chatTitleSourceFromTurnText(formatted), "Send this to Friday Friends");

  const attachmentOnly = formatContextAttachmentsText("", [
    {
      kind: "note",
      id: "33333333-3333-4333-8333-333333333333",
      title: "Wi-Fi",
      body: "cedar-pine-42",
      scopeLabel: "Personal",
    },
  ]);
  assert.equal(parseAttachedContextText(attachmentOnly).promptText, "");
  assert.equal(chatTitleSourceFromTurnText(attachmentOnly), "Wi-Fi");
  assert.deepEqual(parseAttachedContextText("Plain message with no attachments"), {
    attachments: [],
    promptText: "Plain message with no attachments",
  });
});

test("serviceOrigin honours optional RECEIPTY_SERVICE_ORIGIN on Vercel production while isolating previews", () => {
  const keys = [
    "VERCEL_ENV",
    "VERCEL_PROJECT_PRODUCTION_URL",
    "VERCEL_BRANCH_URL",
    "VERCEL_URL",
    "RECEIPTY_SERVICE_ORIGIN",
  ];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const resetEnv = () => {
    for (const key of keys) delete process.env[key];
  };
  try {
    resetEnv();
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "example.org";
    assert.equal(serviceOrigin(), "https://example.org");

    process.env.RECEIPTY_SERVICE_ORIGIN = "https://home.example.org";
    assert.equal(serviceOrigin(), "https://home.example.org");

    for (const bad of [
      "http://home.example.org",
      "http://localhost:3000",
      "https://home.example.org/",
      "https://home.example.org/app",
      "https://home.example.org:443",
      "https://user:pass@home.example.org",
      " https://home.example.org",
      "not-a-url",
    ]) {
      process.env.RECEIPTY_SERVICE_ORIGIN = bad;
      assert.throws(() => serviceOrigin(), /RECEIPTY_SERVICE_ORIGIN/, bad);
    }

    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_BRANCH_URL = "branch.vercel.app";
    process.env.RECEIPTY_SERVICE_ORIGIN = "https://home.example.org";
    assert.equal(serviceOrigin(), "https://branch.vercel.app");

    resetEnv();
    process.env.RECEIPTY_SERVICE_ORIGIN = "http://localhost:3000";
    assert.equal(serviceOrigin(), "http://localhost:3000");
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test("onboarding claim, member invite, and welcome slips render through Satori and virtual paper", async () => {
  const longName = "little pocket sparrow in the sunlit kitchen nook";
  const documents = [
    claimSlipDocument("https://home.example.org/claim/11111111-1111-4111-8111-111111111111#" + "a".repeat(43)),
    memberInviteSlipDocument(
      { name: "pip", icon: "pip" },
      "https://home.example.org/printers/22222222-2222-4222-8222-222222222222/member-invites/11111111-1111-4111-8111-111111111111#" +
        "b".repeat(43),
      true,
    ),
    memberInviteSlipDocument(
      { name: "pip", icon: "biscuit" },
      "https://home.example.org/printers/22222222-2222-4222-8222-222222222222/member-invites/11111111-1111-4111-8111-111111111111#" +
        "c".repeat(43),
      false,
    ),
    welcomeSlipDocument({ name: longName, icon: "lantern" }, { fullMode: true, origin: "https://home.example.org" }),
    welcomeSlipDocument({ name: "pip", icon: "leaf" }, { fullMode: false, origin: "https://home.example.org" }),
  ];

  for (const doc of documents) {
    assert.equal(printDocumentSchema.safeParse(doc).success, true);
    const slip = await renderPrintDocument(doc);
    assert.equal(slip.widthDots, paperWidthDots);
    const rendered = await renderPaper(encodeEscpos(slip));
    assert.equal(rendered.cuts.length, 1);
    assert.ok(rendered.png.length > 500);
  }
});

test("appIconSvg renders rounded-tile favicons for Receipty and printers and rejects unknown variants", () => {
  const receiptySvg = appIconSvg("receipty");
  assert.ok(receiptySvg);
  assert.match(receiptySvg, /viewBox="0 0 32 32"/);
  assert.match(receiptySvg, /rx="9\.5"/);
  assert.match(receiptySvg, /fill="#1c1b18"/);

  const printerSvg = appIconSvg("pip-blue");
  assert.ok(printerSvg);
  assert.match(printerSvg, /fill="#3451d1"/);

  assert.equal(appIconSvg("unknown-blue"), null);
  assert.equal(appIconSvg("pip-neon"), null);
});

test("resolveMemoryBlobConfig prefers dedicated Eve memory store and falls back to scoped shared Blob store", () => {
  assert.deepEqual(
    resolveMemoryBlobConfig({
      EVE_MEMORY_BLOB_STORE_ID: "store_dedicated",
      BLOB_STORE_ID: "store_shared",
      VERCEL_ENV: "production",
    }),
    { storeId: "store_dedicated", token: undefined },
  );

  assert.deepEqual(
    resolveMemoryBlobConfig({
      BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_shared",
      VERCEL_ENV: "preview",
    }),
    { storeId: undefined, token: "vercel_blob_rw_shared", prefix: "preview/eve/memory/file" },
  );

  assert.deepEqual(
    resolveMemoryBlobConfig({
      BLOB_STORE_ID: "store_shared",
    }),
    { storeId: "store_shared", token: undefined, prefix: "production/eve/memory/file" },
  );

  assert.throws(() => resolveMemoryBlobConfig({}), /Eve's memory store is not connected/);
});
