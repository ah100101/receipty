import assert from "node:assert/strict";
import { createDecipheriv, createECDH, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";
import test from "node:test";
import vm from "node:vm";
import { SignJWT } from "jose";
import jsQR from "jsqr";
import sharp from "sharp";
import { z } from "zod";
import { agentAccessTokenAudience } from "@receipty/shared/agent-credentials";
import {
  agentPrintDocumentSchema,
  canonicalizePrintDocument,
  printDocumentSchema,
} from "@receipty/shared/print-document";
import { prepareAgentSlipForUpload } from "../../../agent/lib/slip-images.ts";
import { resolveMemoryBlobConfig, verifiedAccessToken } from "../../../agent/lib/receipty.ts";
import { signAgentAccessToken } from "../lib/agent/credentials.ts";
import {
  resolveUploadedDocument,
  sameUploadedSlipStructure,
  uploadNormalizationOptions,
} from "../lib/agent/slip-uploads.ts";
import { FacePropAssignments } from "../lib/booth/face-prop-assignments.ts";
import { guestKeepsakeIds, signGuestCookieValue } from "../lib/booth/keepsakes.ts";
import { validProof } from "../lib/device-auth.ts";
import { hasValidClipSignature, MediaBlobMissingError, normalizeAgentImage } from "../lib/media/media.ts";
import {
  encryptWebPushPayload,
  isAllowedPushEndpoint,
  isValidPushContact,
  isValidPushDestination,
  maximumPushPayloadBytes,
  resolvePushContact,
} from "../lib/web-push.ts";
import { truncateToCodeUnits } from "../lib/print/emoji.ts";
import { buildDotGainLut, ditherSerpentineFloydSteinberg } from "../lib/print/halftone.ts";
import {
  encodeEscpos,
  paperWidthDots,
  PrintDocumentRenderError,
  PrintDocumentTooLongError,
  renderPrintDocument,
  slipFontPrints,
  unprintableTextRefusal,
} from "../lib/print/render.ts";
import { renderPaper } from "../lib/virtual-printer/paper.ts";
import { blobScope, serviceOrigin, verifyOperatorOidcToken } from "@receipty/shared/deployment";
import {
  authorizeOperator,
  authorizePrinterEnrollmentOperator,
  chipIdPattern,
  classifyBoardStatus,
  operatorApiAudience,
  printerEnrollmentAudience,
  printerEnrollmentProofOperation,
} from "../lib/printer-enrollment.ts";
import {
  firmwareOtaSigningMessage,
  verifyFirmwareReleaseSignature,
} from "@receipty/shared/firmware-ota";
import { parseReportedFirmware, selectEligibleOtaRelease } from "../lib/firmware-ota.ts";
import { isMcpTokenFreshForGrant } from "../lib/print/grants.ts";
import {
  isApprovedOAuthRedirect,
  isDeclinedOAuthRedirect,
  requestedOAuthScopesFrom,
} from "../lib/print/mcp-connection.ts";
import {
  composeGroupPrintDocument,
  documentExcerpt,
  extractDocumentDisclosures,
  stripPaperReplyQr,
} from "../lib/household/messages.ts";
import { decideReplyTarget } from "../lib/household/replies.ts";
import { safeNextPath, signInUrl } from "../lib/household/session.ts";
import { resolveDevicePrefix } from "../../../scripts/lib/vercel-operator.mjs";
import { normalizedPrinterName, validQuietHours } from "@receipty/shared/printer-identity";
import { parseTaskLine } from "@receipty/shared/todo-limits";
import { activeTagTokenAtCursor, replaceActiveTagToken } from "../components/household/todo-tag-cursor.ts";
import { listDocument, maximumPrintableTodoTaskCount } from "../lib/household/todos.ts";
import {
  chatTitleSourceFromTurnText,
  formatContextAttachmentsText,
  parseAttachedContextText,
} from "../lib/agent/attachment-blocks.ts";
import { claimSlipDocument, memberInviteSlipDocument } from "../lib/household/claim-paper.ts";
import { noteDocument } from "../lib/household/notes.ts";
import { welcomeSlipDocument } from "../lib/household/welcome-slip.ts";
import { formatInstant } from "../lib/household/clock-time.ts";
import { appManifest } from "../lib/household/installed-app.ts";
import {
  darkThemeColor,
  lightThemeColor,
  shellPreferencesScript,
  syncThemeColorMeta,
} from "../lib/household/shell-preferences.ts";
import { maximumPrintRequestBytes } from "../lib/print/http.ts";
import { sanitizePrintDocumentForRead } from "../lib/print/jobs.ts";
import { betterAuth } from "better-auth/minimal";
import { jwt } from "better-auth/plugins/jwt";
import { mcp } from "@better-auth/mcp";
import { browserNavigationAuthorizeRequest } from "../lib/household/auth.ts";
import { printMcpHandler, readSingleJsonRpcBody } from "../lib/print/mcp.ts";
import {
  isSupportedVoiceAudioBytes,
  maximumVoiceRecordingBytes,
  resolveTranscriptionCostUsd,
} from "../lib/agent/transcribe.ts";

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

test("Slip font check fast-paths ASCII, accepts Latin/Cyrillic/monochrome emoji, and refuses unsupported scripts and tofu traps", async () => {
  assert.equal(await slipFontPrints("Hello world\n\t123!"), true);
  assert.equal(await slipFontPrints("Café naïve — Привет"), true);
  assert.equal(await slipFontPrints("Sunflowers 🌻 🎉 ❤️ ☕️ 👍🏽 1️⃣ 👨‍👩‍👧‍👦 🇺🇸"), true);
  assert.equal(await slipFontPrints("e\u0301"), true);
  assert.equal(await slipFontPrints("你好"), false);
  assert.equal(await slipFontPrints("A\u035C"), false);
  assert.equal(await slipFontPrints("🇿🇿"), false);
  assert.equal(await slipFontPrints("\u200B"), false);
  assert.equal(await slipFontPrints("\u200D"), false);
  assert.equal(await slipFontPrints("\u0000"), false);
  assert.equal(await slipFontPrints("\u0301"), false);
  assert.equal(await slipFontPrints("\uD800"), false);
  const refusal = await unprintableTextRefusal("Hello 你好", "this name");
  assert.ok(refusal);
  assert.match(refusal.reason, /你/);
  assert.match(refusal.reason, /this name/);
});

test("Slip renderer produces 576-dot ESC/POS that round-trips through the virtual printer", async () => {
  const slip = await renderPrintDocument({
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: "Sunday pancakes 🥞" },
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
    () => renderPrintDocument({ version: 1, theme: "message", elements: [{ type: "text", text: "a你a好" }] }),
    (error) => error instanceof PrintDocumentRenderError && /elements\[0\]/.test(error.message) && /你/.test(error.message),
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

  const emojiPreview = await rpc("tools/call", {
    name: "preview_document",
    arguments: {
      document: {
        version: 1,
        theme: "message",
        elements: [{ type: "text", text: "Hi 🌻" }],
      },
    },
  });
  assert.notEqual(emojiPreview.isError, true);

  const unsupportedScriptRefusal = await rpc("tools/call", {
    name: "preview_document",
    arguments: {
      document: {
        version: 1,
        theme: "message",
        elements: [{ type: "text", text: "Hi 你好" }],
      },
    },
  });
  assert.equal(unsupportedScriptRefusal.isError, true);
  assert.match(unsupportedScriptRefusal.content[0].text, /你/);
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

  const lineArtSlip = await renderPrintDocument(
    {
      version: 1,
      theme: "message",
      elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000021", alt: "Line drawing" }],
    },
    undefined,
    undefined,
    async (id) => {
      const buf = images.get(id);
      if (!buf) throw new MediaBlobMissingError(id);
      return buf;
    },
  );
  assert.equal(lineArtSlip.widthDots, paperWidthDots);
  const countBlackInRow = (raster, row) => {
    let black = 0;
    for (let column = 0; column < paperWidthDots; column++) {
      if (raster.dots[row * paperWidthDots + column] === 0) black++;
    }
    return black;
  };
  const midRow = Math.floor(lineArtSlip.heightDots / 2);
  // Crisp thresholding: solid black horizontal band in the center, pure white rows above and below.
  assert.ok(countBlackInRow(lineArtSlip, midRow) > 350, "expected solid black stripe across center row");
  assert.equal(countBlackInRow(lineArtSlip, Math.max(0, midRow - 120)), 0, "expected pure white band above stripe");

  const gradientSlip = await renderPrintDocument(
    {
      version: 1,
      theme: "message",
      elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000022", alt: "Shaded illustration" }],
    },
    undefined,
    undefined,
    async (id) => {
      const buf = images.get(id);
      if (!buf) throw new MediaBlobMissingError(id);
      return buf;
    },
  );
  assert.equal(gradientSlip.widthDots, paperWidthDots);
  const gradMidRow = Math.floor(gradientSlip.heightDots / 2);
  let leftBlack = 0;
  let rightBlack = 0;
  let midTransitions = 0;
  for (let col = 40; col < 160; col++) if (gradientSlip.dots[gradMidRow * paperWidthDots + col] === 0) leftBlack++;
  for (let col = 416; col < 536; col++) if (gradientSlip.dots[gradMidRow * paperWidthDots + col] === 0) rightBlack++;
  for (let col = 200; col < 376; col++) {
    if (gradientSlip.dots[gradMidRow * paperWidthDots + col] !== gradientSlip.dots[gradMidRow * paperWidthDots + col - 1])
      midTransitions++;
  }
  assert.ok(leftBlack > rightBlack * 3, `expected darker left (${leftBlack}) than right (${rightBlack})`);
  assert.ok(midTransitions >= 20, `expected Floyd-Steinberg halftone transitions in midtones, got ${midTransitions}`);

  // MediaBlobMissingError turns into PrintDocumentRenderError (422), while unexpected storage errors fail fast.
  await assert.rejects(
    renderPrintDocument(
      {
        version: 1,
        theme: "message",
        elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000099", alt: "Missing" }],
      },
      undefined,
      undefined,
      async (id) => {
        throw new MediaBlobMissingError(id);
      },
    ),
    PrintDocumentRenderError,
  );
  await assert.rejects(
    renderPrintDocument(
      {
        version: 1,
        theme: "message",
        elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000099", alt: "Outage" }],
      },
      undefined,
      undefined,
      async () => {
        throw new Error("Blob store 503 outage");
      },
    ),
    (error) => error instanceof Error && !(error instanceof PrintDocumentRenderError) && /503 outage/.test(error.message),
  );

  const escpos = encodeEscpos(gradientSlip);
  const paper = await renderPaper(escpos);
  assert.equal(paper.cuts.length, 1);
  assert.ok(paper.height >= gradientSlip.heightDots);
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

test("todo composer #tag cursor parsing stays aligned with parseTaskLine", () => {
  assert.deepEqual(activeTagTokenAtCursor("Buy milk #gr", 12, 12), { query: "gr", tokenStart: 9, tokenEnd: 12 });
  assert.deepEqual(activeTagTokenAtCursor("Buy milk #gr   \nEggs", 12, 12), { query: "gr", tokenStart: 9, tokenEnd: 12 });
  assert.equal(activeTagTokenAtCursor(" #gr", 4, 4), null);
  assert.equal(activeTagTokenAtCursor("#gr", 3, 3), null);
  assert.equal(activeTagTokenAtCursor("Buy #gr milk", 7, 7), null);
  assert.equal(activeTagTokenAtCursor("Buy milk #gr", 9, 12), null);
  assert.deepEqual(
    replaceActiveTagToken("Buy milk #gr\nEggs", { query: "gr", tokenStart: 9, tokenEnd: 12 }, "groceries"),
    { value: "Buy milk #groceries\nEggs", cursor: 19 },
  );
});

test("listDocument prints grouped, filtered, completed-only, and schema-capped lists cleanly", async () => {
  const sampleTasks = [
    { id: "a", text: "10 apples", tag: "groceries", completed: false, createdAt: "2026-12-29T09:01:00.000000Z" },
    { id: "b", text: "Wood glue", tag: "hardware", completed: false, createdAt: "2026-12-29T09:02:00.000000Z" },
    { id: "c", text: "2 apples", tag: "groceries", completed: false, createdAt: "2026-12-29T09:03:00.000000Z" },
    { id: "d", text: "Call dentist", tag: "", completed: false, createdAt: "2026-12-29T09:04:00.000000Z" },
    { id: "e", text: "Milk", tag: "Groceries", completed: false, createdAt: "2026-12-29T09:05:00.000000Z" },
    { id: "f", text: "Coffee beans", tag: "errands", completed: true, createdAt: "2026-12-29T08:00:00.000000Z" },
  ];
  const openOnly = sampleTasks.filter((task) => !task.completed);
  const listMeta = {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Saturday errands",
    printer: { name: "pip" },
  };
  const origin = "https://print.example.org";

  // Category sort groups open tasks under boxed #tag badges without repeating inline tags, and keeps Completed flat.
  const groupedDoc = listDocument(
    listMeta,
    sampleTasks,
    sampleTasks.length,
    { tag: "", includeCompleted: true, sort: "category" },
    origin,
  );
  assert.equal(printDocumentSchema.safeParse(groupedDoc).success, true);
  const groupedStacks = groupedDoc.elements.filter((element) => element.type === "stack");
  assert.equal(groupedStacks.length, 4);
  assert.deepEqual(groupedStacks[0].children[0], { type: "tag", style: "outline", text: "#groceries" });
  assert.deepEqual(groupedStacks[0].children[1], {
    type: "list",
    style: "checkbox",
    items: [
      { text: "10 apples", done: false },
      { text: "2 apples", done: false },
    ],
  });
  const completedHeadingIndex = groupedDoc.elements.findIndex(
    (element) => element.type === "heading" && element.text === "Completed",
  );
  assert.ok(completedHeadingIndex > 0);
  assert.equal(groupedDoc.elements[completedHeadingIndex - 1].type, "divider");
  const groupedSlip = await renderPrintDocument(groupedDoc);
  assert.equal(groupedSlip.widthDots, paperWidthDots);

  // Completed-only prints must not emit two consecutive dividers.
  const completedOnlyDoc = listDocument(
    listMeta,
    [sampleTasks[5]],
    1,
    { tag: "", includeCompleted: true, sort: "category" },
    origin,
  );
  assert.equal(printDocumentSchema.safeParse(completedOnlyDoc).success, true);
  assert.equal(completedOnlyDoc.elements.filter((element) => element.type === "divider").length, 1);

  // Filtered category print omits redundant group headers and repeated inline tags.
  const filteredTasks = openOnly.filter((task) => task.tag === "groceries");
  const filteredDoc = listDocument(
    listMeta,
    filteredTasks,
    filteredTasks.length,
    { tag: "groceries", includeCompleted: false, sort: "category" },
    origin,
  );
  assert.equal(printDocumentSchema.safeParse(filteredDoc).success, true);
  assert.equal(filteredDoc.elements.some((element) => element.type === "stack"), false);
  assert.deepEqual(filteredDoc.elements[3], {
    type: "list",
    style: "checkbox",
    items: [
      { text: "10 apples", done: false },
      { text: "2 apples", done: false },
    ],
  });

  // Flat alphabetical print keeps inline #tag and count=0 stays schema-valid for renderLongestSlip halving.
  const alphaDoc = listDocument(
    listMeta,
    openOnly,
    openOnly.length,
    { tag: "", includeCompleted: false, sort: "alphabetical" },
    origin,
  );
  assert.equal(printDocumentSchema.safeParse(alphaDoc).success, true);
  assert.equal(alphaDoc.elements[3].type, "list");
  assert.deepEqual(alphaDoc.elements[3].items[0], { text: "2 apples · #groceries", done: false });
  assert.deepEqual(alphaDoc.elements[3].items[2], { text: "Call dentist", done: false });

  const zeroDoc = listDocument(listMeta, openOnly, 0, { tag: "", includeCompleted: false, sort: "category" }, origin);
  assert.equal(printDocumentSchema.safeParse(zeroDoc).success, true);
  assert.equal(zeroDoc.elements.some((element) => element.type === "list" || element.type === "stack"), false);

  // Schema caps: 50 distinct categories (>128 elements) and 40 max-length tasks (>8000 chars) clamp cleanly.
  const fiftyCategories = Array.from({ length: 50 }, (_, index) => ({
    id: `cat-${index}`,
    text: `Task ${index}`,
    tag: `cat${String(index).padStart(2, "0")}`,
    completed: false,
    createdAt: `2026-12-29T10:00:00.${String(index).padStart(6, "0")}Z`,
  }));
  const maxGroupedCount = maximumPrintableTodoTaskCount(
    listMeta,
    fiftyCategories,
    { tag: "", includeCompleted: false, sort: "category" },
    origin,
  );
  assert.ok(maxGroupedCount > 0 && maxGroupedCount < 50);
  const clampedGroupedDoc = listDocument(
    listMeta,
    fiftyCategories,
    maxGroupedCount,
    { tag: "", includeCompleted: false, sort: "category" },
    origin,
  );
  assert.equal(printDocumentSchema.safeParse(clampedGroupedDoc).success, true);

  const fortyLongTasks = Array.from({ length: 40 }, (_, index) => ({
    id: `long-${index}`,
    text: "x".repeat(200),
    tag: "groceries",
    completed: false,
    createdAt: `2026-12-29T10:00:00.${String(index).padStart(6, "0")}Z`,
  }));
  const maxLongCount = maximumPrintableTodoTaskCount(
    listMeta,
    fortyLongTasks,
    { tag: "", includeCompleted: false, sort: "created" },
    origin,
  );
  assert.ok(maxLongCount > 0 && maxLongCount < 40);
  const clampedLongDoc = listDocument(
    listMeta,
    fortyLongTasks,
    maxLongCount,
    { tag: "", includeCompleted: false, sort: "created" },
    origin,
  );
  assert.equal(printDocumentSchema.safeParse(clampedLongDoc).success, true);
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

test("validProof enforces P-256 curve, canonical SPKI, origin binding, and operation domain separation", () => {
  const prevOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  const prevVercelEnv = process.env.VERCEL_ENV;
  delete process.env.VERCEL_ENV;
  process.env.RECEIPTY_SERVICE_ORIGIN = "https://receipty.example";
  try {
    const deviceId = "00000000-0000-4000-8000-000000000101";
    const nonce = randomBytes(32).toString("base64url");
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const spki = publicKey.export({ format: "der", type: "spki" }).toString("base64url");
    const signMessage = (origin, operation, id = deviceId, challenge = nonce) =>
      sign("sha256", Buffer.from(["receipty-v1", origin, operation, id, challenge].join("\n")), privateKey).toString("base64url");

    const enrollSig = signMessage("https://receipty.example", "enroll");
    assert.equal(validProof(spki, enrollSig, "enroll", deviceId, nonce), true);
    assert.equal(validProof(spki, enrollSig, "session", deviceId, nonce), false, "operation domain separation");
    assert.equal(validProof(spki, enrollSig, "enroll", deviceId, nonce + "x"), false, "nonce binding");
    assert.equal(validProof(spki, signMessage("https://other.example", "enroll"), "enroll", deviceId, nonce), false, "origin binding");

    // Non-P-256 curve must be rejected even if validly signed.
    const p384 = generateKeyPairSync("ec", { namedCurve: "secp384r1" });
    const p384Spki = p384.publicKey.export({ format: "der", type: "spki" }).toString("base64url");
    const p384Sig = sign("sha256", Buffer.from(["receipty-v1", "https://receipty.example", "enroll", deviceId, nonce].join("\n")), p384.privateKey).toString("base64url");
    assert.equal(validProof(p384Spki, p384Sig, "enroll", deviceId, nonce), false);
  } finally {
    if (prevOrigin === undefined) delete process.env.RECEIPTY_SERVICE_ORIGIN;
    else process.env.RECEIPTY_SERVICE_ORIGIN = prevOrigin;
    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;
  }
});

test("guestKeepsakeIds accepts valid HMAC cookies and rejects tampered IDs, timestamps, or malformed values", () => {
  const prevSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = "a".repeat(48);
  try {
    const keepsakeId = "00000000-0000-4000-8000-000000000202";
    const until = Date.now() + 3_600_000;
    const validValue = signGuestCookieValue(keepsakeId, until);

    assert.deepEqual(
      guestKeepsakeIds([
        { name: `receipty_keepsake_${keepsakeId}`, value: validValue },
        { name: "unrelated_cookie", value: "abc" },
        { name: "receipty_keepsake_other-id", value: validValue },
        { name: `receipty_keepsake_${keepsakeId}`, value: `${until + 1}.${validValue.split(".")[1]}` },
        { name: `receipty_keepsake_${keepsakeId}`, value: "not-a-number.sig" },
      ]),
      [keepsakeId],
    );
  } finally {
    if (prevSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = prevSecret;
  }
});

test("agent access tokens round-trip via HS256, reject bad signatures, and fail fast on signed schema drift", async () => {
  const prevSecret = process.env.BETTER_AUTH_SECRET;
  const prevOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  const prevVercelEnv = process.env.VERCEL_ENV;
  delete process.env.VERCEL_ENV;
  process.env.BETTER_AUTH_SECRET = "b".repeat(48);
  process.env.RECEIPTY_SERVICE_ORIGIN = "https://receipty.example";
  try {
    const printerId = "00000000-0000-4000-8000-000000000303";
    const token = await signAgentAccessToken({
      userId: "user_1",
      personName: "Alex",
      ownershipPeriodId: printerId,
      printerName: "Kitchen",
      printerVoice: "Dry",
      eveSessionId: "sess_1",
      timeZone: "America/Chicago",
    });
    const verified = await verifiedAccessToken(
      new Request("https://receipty.example/eve/v1/session/sess_1", { headers: { authorization: `Bearer ${token}` } }),
    );
    assert.equal(verified?.sub, "user_1");
    assert.equal(verified?.printer, printerId);
    assert.equal(verified?.eve_session, "sess_1");

    const tampered = await verifiedAccessToken(
      new Request("https://receipty.example/eve/v1/session/sess_1", { headers: { authorization: `Bearer ${token}x` } }),
    );
    assert.equal(tampered, null);

    // Valid HMAC signature from our own secret with malformed claims must throw (contract drift, not silent 401).
    const { agentAccessTokenSecret } = await import("@receipty/shared/agent-credentials");
    const drifted = await new SignJWT({ printer: "not-a-uuid" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("https://receipty.example")
      .setAudience(agentAccessTokenAudience)
      .setSubject("user_1")
      .setIssuedAt()
      .setExpirationTime("5 minutes")
      .sign(new TextEncoder().encode(agentAccessTokenSecret()));
    await assert.rejects(
      verifiedAccessToken(
        new Request("https://receipty.example/eve/v1/session/sess_1", { headers: { authorization: `Bearer ${drifted}` } }),
      ),
      /schema validation/,
    );
  } finally {
    if (prevSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = prevSecret;
    if (prevOrigin === undefined) delete process.env.RECEIPTY_SERVICE_ORIGIN;
    else process.env.RECEIPTY_SERVICE_ORIGIN = prevOrigin;
    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;
  }
});

test("FacePropAssignments assigns left-to-right, preserves identity across reorders, handles occlusion, and fails fast", () => {
  const makeFace = (centerX, centerY, eyeSpan = 0.1) => {
    const landmarks = [];
    landmarks[33] = { x: centerX - eyeSpan / 2, y: centerY, z: 0 };
    landmarks[263] = { x: centerX + eyeSpan / 2, y: centerY, z: 0 };
    return landmarks;
  };
  const tracker = new FacePropAssignments(["sunglasses", "crown", "party"]);

  // Detector returns right face first; slots should still allocate left-to-right.
  const frame1 = tracker.update([makeFace(0.75, 0.5), makeFace(0.25, 0.5)], 1000, "sunglasses");
  assert.equal(frame1[0].slot, 1);
  assert.equal(frame1[1].slot, 0);
  assert.equal(frame1[1].headProp, "sunglasses");
  assert.equal(frame1[0].headProp, "crown");

  // Swapped order + small movement retains the same slots.
  const frame2 = tracker.update([makeFace(0.27, 0.51), makeFace(0.74, 0.49)], 1200, "sunglasses");
  assert.equal(frame2[0].slot, 0);
  assert.equal(frame2[1].slot, 1);

  // Brief occlusion (< 2000ms) retains slot 1 so reappearance keeps it.
  tracker.update([makeFace(0.27, 0.51)], 2000, "sunglasses");
  const frame4 = tracker.update([makeFace(0.27, 0.51), makeFace(0.74, 0.49)], 2900, "sunglasses");
  assert.equal(frame4[1].slot, 1);

  // After >= 2000ms absent, slot 1 expires and a newly arriving face can claim it cleanly.
  tracker.update([makeFace(0.27, 0.51)], 5500, "sunglasses");
  const frame6 = tracker.update([makeFace(0.27, 0.51), makeFace(0.5, 0.5)], 5600, "crown");
  assert.equal(frame6[0].headProp, "crown");
  assert.equal(frame6[1].slot, 1);
  assert.equal(frame6[1].headProp, "party");

  assert.throws(() => tracker.update([[]], 5700, "sunglasses"), /incomplete/);
  assert.throws(() => tracker.update([makeFace(0.27, 0.51)], 5700, "nonexistent"), /unavailable/);
});

test("blobScope and resolveMemoryBlobConfig resolve consistent scopes and fail fast on invalid VERCEL_ENV", () => {
  assert.equal(blobScope({ VERCEL_ENV: "production" }), "production");
  assert.equal(blobScope({ VERCEL_ENV: "preview" }), "preview");
  assert.equal(blobScope({ NODE_ENV: "production" }), "production");
  assert.equal(blobScope({ NODE_ENV: "development" }), "development");
  assert.throws(() => blobScope({ VERCEL_ENV: "staging" }), /VERCEL_ENV must be/);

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
      NODE_ENV: "production",
    }),
    { storeId: "store_shared", token: undefined, prefix: "production/eve/memory/file" },
  );

  assert.throws(() => resolveMemoryBlobConfig({}), /Eve's memory store is not connected/);
});

test("hasValidClipSignature accepts valid WebM/MP4 headers and rejects spoofed or truncated payloads", () => {
  assert.equal(hasValidClipSignature(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]), "video/webm"), true);
  assert.equal(hasValidClipSignature(Buffer.from("<html><script>alert(1)</script></html>"), "video/webm"), false);
  assert.equal(hasValidClipSignature(Buffer.from([0x1a, 0x45, 0xdf]), "video/webm"), false);

  assert.equal(
    hasValidClipSignature(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]), "video/mp4"),
    true,
  );
  assert.equal(hasValidClipSignature(Buffer.from("<html><body>not mp4</body></html>"), "video/mp4"), false);
  assert.equal(hasValidClipSignature(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]), "video/mp4"), false);
  assert.equal(hasValidClipSignature(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), "text/html"), false);
});

test("appManifest preserves Android WebAPK install invariants", () => {
  for (const variant of ["receipty", "pip-blue"]) {
    const manifest = appManifest(variant);
    assert.ok(manifest, variant);
    assert.equal(manifest.id, "/");
    assert.equal(manifest.start_url, "/");
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.name, "Receipty");
    assert.equal(manifest.short_name, "Receipty");
    assert.equal(manifest.background_color, lightThemeColor);
    assert.equal(manifest.theme_color, darkThemeColor);
    assert.deepEqual(manifest.icons, [
      { src: `/app-icons/${variant}/192`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/app-icons/${variant}/512`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/app-icons/${variant}/512`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
  }
  assert.equal(appManifest("not-a-variant"), null);
});

test("shellPreferencesScript and syncThemeColorMeta maintain single unconditional theme-color and color-scheme tags", () => {
  const createMockHead = (initialMetas = []) => {
    const nodes = [];
    const makeMeta = ({ name = "", content = "", media = null } = {}) => {
      const attrs = new Map();
      if (name) attrs.set("name", name);
      if (content) attrs.set("content", content);
      if (media !== null) attrs.set("media", media);
      const node = {
        get name() {
          return attrs.get("name") ?? "";
        },
        set name(v) {
          attrs.set("name", v);
        },
        get content() {
          return attrs.get("content") ?? "";
        },
        set content(v) {
          attrs.set("content", v);
        },
        getAttribute(k) {
          return attrs.has(k) ? attrs.get(k) : null;
        },
        setAttribute(k, v) {
          attrs.set(k, String(v));
        },
        hasAttribute(k) {
          return attrs.has(k);
        },
        remove() {
          const i = nodes.indexOf(node);
          if (i >= 0) nodes.splice(i, 1);
        },
      };
      return node;
    };
    for (const init of initialMetas) nodes.push(makeMeta(init));
    return {
      nodes,
      makeMeta,
      head: {
        querySelectorAll(selector) {
          const match = selector.match(/^meta\[name="([^"]+)"\]$/);
          if (!match) return [];
          return nodes.filter((n) => n.name === match[1]);
        },
        appendChild(node) {
          nodes.push(node);
          return node;
        },
      },
    };
  };

  for (const scenario of [
    { cookie: "", osDark: false, expected: "light", color: lightThemeColor },
    { cookie: "", osDark: true, expected: "dark", color: darkThemeColor },
    { cookie: "receipty.theme=light", osDark: true, expected: "light", color: lightThemeColor },
    { cookie: "receipty.theme=dark", osDark: false, expected: "dark", color: darkThemeColor },
  ]) {
    const { head, makeMeta } = createMockHead([
      { name: "theme-color", content: "#000000", media: "(prefers-color-scheme: dark)" },
    ]);
    const htmlAttrs = new Map();
    const document = {
      cookie: scenario.cookie,
      documentElement: { setAttribute: (k, v) => htmlAttrs.set(k, String(v)) },
      head,
      createElement: () => makeMeta(),
    };
    const window = {
      matchMedia: (q) => ({ matches: q === "(prefers-color-scheme: dark)" && scenario.osDark }),
    };
    vm.runInNewContext(shellPreferencesScript, { document, window, Intl, encodeURIComponent });

    assert.equal(htmlAttrs.get("data-theme"), scenario.expected);
    const themeMetas = head.querySelectorAll('meta[name="theme-color"]');
    const schemeMetas = head.querySelectorAll('meta[name="color-scheme"]');
    assert.equal(themeMetas.length, 1);
    assert.equal(themeMetas[0].getAttribute("content"), scenario.color);
    assert.equal(themeMetas[0].hasAttribute("media"), false);
    assert.equal(schemeMetas.length, 1);
    assert.equal(schemeMetas[0].getAttribute("content"), scenario.expected);
  }

  // syncThemeColorMeta updates a single clean tag in-place (preserving node identity for atomic Blink IPC).
  const { head, makeMeta } = createMockHead([
    { name: "theme-color", content: lightThemeColor },
    { name: "color-scheme", content: "light" },
  ]);
  const originalThemeNode = head.querySelectorAll('meta[name="theme-color"]')[0];
  const prevDocument = globalThis.document;
  globalThis.document = { head, createElement: () => makeMeta() };
  try {
    syncThemeColorMeta("dark");
    const updated = head.querySelectorAll('meta[name="theme-color"]');
    assert.equal(updated.length, 1);
    assert.equal(updated[0], originalThemeNode);
    assert.equal(updated[0].getAttribute("content"), darkThemeColor);
    assert.equal(head.querySelectorAll('meta[name="color-scheme"]')[0].getAttribute("content"), "dark");
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test("browserNavigationAuthorizeRequest forces HTTP 302 redirects on /oauth2/authorize regardless of Accept or Sec-Fetch-Mode", async () => {
  const auth = betterAuth({
    appName: "Receipty",
    secret: randomBytes(32).toString("hex"),
    baseURL: "https://receipty.example",
    trustedOrigins: ["https://receipty.example"],
    advanced: { cookiePrefix: "receipty" },
    emailAndPassword: { enabled: true },
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/connect/sign-in",
        consentPage: "/connect/consent",
        resource: "https://receipty.example/mcp",
        scopes: ["print", "offline_access"],
        grantTypes: ["authorization_code", "refresh_token"],
      }),
    ],
  });

  const ctx = await auth.$context;
  const clientId = "https://claude.ai/oauth/claude-code-client-metadata";
  await ctx.adapter.create({
    model: "oauthClient",
    data: {
      clientId,
      name: "Claude Code",
      redirectUris: ["http://localhost/callback"],
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      scopes: ["print", "offline_access"],
      public: true,
      tokenEndpointAuthMethod: "none",
      type: "native",
      applicationType: "native",
      skipConsent: false,
      disabled: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
  await ctx.adapter.create({
    model: "oauthClientResource",
    data: {
      clientId,
      resourceId: "https://receipty.example/mcp",
      createdAt: new Date(),
    },
  });

  const signup = await auth.api.signUpEmail({
    body: { name: "Alex", email: "alex@example.com", password: "correct-horse-battery-staple" },
    returnHeaders: true,
  });
  const sessionCookie = signup.headers.get("set-cookie")?.split(";")[0];
  assert.ok(sessionCookie, "expected session cookie from signup");

  const authorizeUrl =
    "https://receipty.example/api/auth/oauth2/authorize?" +
    new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: "http://localhost:60567/callback",
      scope: "print offline_access",
      state: "state-123",
      prompt: "consent",
      code_challenge: "lDrl-UOgXMFr8eClPuzeuAr374Ugf7CtABA3dU2_CTY",
      code_challenge_method: "S256",
      resource: "https://receipty.example/mcp",
    }).toString();

  // Without normalization, Accept mentioning application/json causes Better Auth to return 200 JSON instead of 302.
  const rawResponse = await auth.handler(
    new Request(authorizeUrl, {
      method: "GET",
      headers: {
        cookie: sessionCookie,
        accept: "text/html,application/xhtml+xml,application/json;q=0.8,*/*;q=0.8",
        "sec-fetch-mode": "navigate",
      },
    }),
  );
  assert.equal(rawResponse.status, 200);
  const rawBody = await rawResponse.json();
  assert.equal(rawBody.redirect, true);
  assert.match(rawBody.url, /^\/connect\/consent\?/);

  // With browserNavigationAuthorizeRequest, every problematic header combination gets a clean 302 redirect.
  for (const headers of [
    {
      cookie: sessionCookie,
      accept: "text/html,application/xhtml+xml,application/json;q=0.8,*/*;q=0.8",
      "sec-fetch-mode": "navigate",
    },
    {
      cookie: sessionCookie,
      accept: "application/json",
      "sec-fetch-mode": "cors",
    },
    {
      cookie: sessionCookie,
    },
  ]) {
    const normalized = browserNavigationAuthorizeRequest(new Request(authorizeUrl, { method: "GET", headers }));
    assert.equal(normalized.headers.get("cookie"), sessionCookie);
    const response = await auth.handler(normalized);
    assert.equal(response.status, 302);
    assert.match(response.headers.get("location") ?? "", /^\/connect\/consent\?/);
    assert.equal(await response.text(), "");
  }
});

test("verifyOperatorOidcToken and authorizePrinterEnrollmentOperator pin project, environment, audience, and fail fast on JWKS outages", async () => {
  const prevProjectId = process.env.VERCEL_PROJECT_ID;
  const prevOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  const prevVercelEnv = process.env.VERCEL_ENV;
  delete process.env.VERCEL_ENV;
  process.env.RECEIPTY_SERVICE_ORIGIN = "https://receipty.example";
  try {
    delete process.env.VERCEL_PROJECT_ID;
    assert.equal(await verifyOperatorOidcToken("any-token", "https://receipty.example/api/printer-enrollments"), "unconfigured");
    assert.equal(
      await authorizePrinterEnrollmentOperator(
        new Request("https://receipty.example/api/printer-enrollments", { headers: { authorization: "Bearer any-token" } }),
      ),
      "unconfigured",
    );

    process.env.VERCEL_PROJECT_ID = "prj_test_123";
    assert.equal(await verifyOperatorOidcToken(null, "https://receipty.example/api/printer-enrollments"), "invalid");
    assert.equal(
      await authorizePrinterEnrollmentOperator(new Request("https://receipty.example/api/printer-enrollments")),
      "invalid",
    );

    let captured = null;
    const okVerify = async (token, options) => {
      captured = { token, options };
      return { payload: { project_id: options.projectId, environment: options.environment } };
    };
    assert.equal(
      await authorizePrinterEnrollmentOperator(
        new Request("https://receipty.example/api/printer-enrollments", {
          headers: { authorization: "Bearer oidc-jwt-value" },
        }),
        { verify: okVerify },
      ),
      "verified",
    );
    assert.deepEqual(captured, {
      token: "oidc-jwt-value",
      options: {
        projectId: "prj_test_123",
        environment: "development",
        audience: printerEnrollmentAudience(),
      },
    });
    assert.equal(printerEnrollmentAudience(), "https://receipty.example/api/printer-enrollments");

    // Token validation and jose@5/6 error codes classify as invalid (401), never 500.
    for (const code of [
      "ERR_VERCEL_OIDC_TOKEN_VALIDATION",
      "ERR_JWT_EXPIRED",
      "ERR_JWT_CLAIM_VALIDATION_FAILED",
      "ERR_JWS_INVALID",
      "ERR_JWS_SIGNATURE_VERIFICATION_FAILED",
      "ERR_JOSE_ALG_NOT_ALLOWED",
      "ERR_JWKS_NO_MATCHING_KEY",
    ]) {
      const status = await verifyOperatorOidcToken("bad-token", printerEnrollmentAudience(), {
        verify: async () => {
          throw Object.assign(new Error(code), { code });
        },
      });
      assert.equal(status, "invalid", code);
    }

    // JWKS/network outages must rethrow instead of silently masquerading as invalid tokens.
    for (const outage of [
      Object.assign(new Error("timeout"), { code: "ERR_JWKS_TIMEOUT" }),
      Object.assign(new Error("invalid jwks"), { code: "ERR_JWKS_INVALID" }),
      new TypeError("fetch failed"),
    ]) {
      await assert.rejects(
        verifyOperatorOidcToken("valid-looking-token", printerEnrollmentAudience(), {
          verify: async () => {
            throw outage;
          },
        }),
        (error) => error === outage,
      );
    }

    // Direct USB-flash enrollment proof uses its own operation and chipId nonce.
    const deviceId = "00000000-0000-4000-8000-000000000404";
    const chipId = "5C:94:05:25:62:1A";
    assert.equal(chipIdPattern.test(chipId), true);
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const spki = publicKey.export({ format: "der", type: "spki" }).toString("base64url");
    const directSig = sign(
      "sha256",
      Buffer.from(["receipty-v1", "https://receipty.example", printerEnrollmentProofOperation, deviceId, chipId].join("\n")),
      privateKey,
    ).toString("base64url");
    assert.equal(validProof(spki, directSig, printerEnrollmentProofOperation, deviceId, chipId), true);
    assert.equal(validProof(spki, directSig, "enroll", deviceId, chipId), false);
    assert.equal(validProof(spki, directSig, "session", deviceId, chipId), false);
  } finally {
    if (prevProjectId === undefined) delete process.env.VERCEL_PROJECT_ID;
    else process.env.VERCEL_PROJECT_ID = prevProjectId;
    if (prevOrigin === undefined) delete process.env.RECEIPTY_SERVICE_ORIGIN;
    else process.env.RECEIPTY_SERVICE_ORIGIN = prevOrigin;
    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;
  }
});

test("MCP OAuth redirect guards, scope checks, and token freshness prevent consent/revocation leaks", () => {
  const origin = "https://receipty.example";
  assert.equal(isApprovedOAuthRedirect("http://127.0.0.1:4321/cb?code=abc&state=1", origin), true);
  assert.equal(isApprovedOAuthRedirect("cursor://oauth/callback?code=abc", origin), true);
  assert.equal(isApprovedOAuthRedirect("https://receipty.example/connect/error?error=invalid_request", origin), false);
  assert.equal(isApprovedOAuthRedirect("https://receipty.example/api/auth/error?code=abc", origin), false);
  assert.equal(isApprovedOAuthRedirect("https://receipty.example/connect/sign-in?code=abc", origin), false);
  assert.equal(isApprovedOAuthRedirect("http://127.0.0.1:4321/cb?error=access_denied", origin), false);
  assert.equal(isApprovedOAuthRedirect("http://127.0.0.1:4321/cb", origin), false);

  assert.equal(isDeclinedOAuthRedirect("http://127.0.0.1:4321/cb?error=access_denied", origin), true);
  assert.equal(isDeclinedOAuthRedirect("https://receipty.example/connect/error?error=access_denied", origin), false);
  assert.equal(isDeclinedOAuthRedirect("http://127.0.0.1:4321/cb?code=abc", origin), false);

  assert.deepEqual(requestedOAuthScopesFrom("client_id=abc&scope=print+offline_access"), ["print", "offline_access"]);
  assert.deepEqual(requestedOAuthScopesFrom("client_id=abc&scope=offline_access"), ["offline_access"]);

  const grantCreatedAt = new Date(1_700_000_205_500);
  assert.equal(isMcpTokenFreshForGrant(1_700_000_205, grantCreatedAt), true);
  assert.equal(isMcpTokenFreshForGrant(1_700_000_203, grantCreatedAt), true);
  assert.equal(isMcpTokenFreshForGrant(1_700_000_202, grantCreatedAt), false);
  assert.equal(isMcpTokenFreshForGrant(1_700_000_100, grantCreatedAt), false);
});

test("stripPaperReplyQr removes same-origin paper reply QRs and paired legacy deadlines while keeping third-party QRs and user tags", () => {
  const previousOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  const origin = "https://receipty.example";
  process.env.RECEIPTY_SERVICE_ORIGIN = origin;
  try {
    const doc = {
      version: 1,
      theme: "message",
      elements: [
        { type: "heading", text: "From Alex" },
        { type: "text", text: "Dinner at 7?" },
        { type: "tag", text: "Replies until tomorrow are fine" },
        { type: "qr", href: `${origin}/s/00000000-0000-4000-8000-000000000001`, label: "Open photo" },
        { type: "qr", href: "https://forum.example/reply/thread-42", label: "External thread" },
        { type: "tag", text: "Replies until Mon 4:00 PM Chicago time" },
        { type: "qr", href: `${origin}/reply/00000000-0000-4000-8000-000000000003#legacysecret`, label: "Scan to reply" },
        { type: "qr", href: `${origin}/reply/00000000-0000-4000-8000-000000000002`, label: "Scan to reply" },
        {
          type: "stack",
          children: [
            { type: "qr", href: `${origin}/reply/nested`, label: "Nested reply" },
            { type: "caption", text: "Keep me" },
          ],
        },
      ],
    };
    const stripped = stripPaperReplyQr(doc);
    assert.equal(stripped.elements.length, 6);
    assert.equal(
      stripped.elements.some((el) => el.type === "qr" && el.href.startsWith(`${origin}/reply/`)),
      false,
    );
    assert.equal(
      stripped.elements.some((el) => el.type === "tag" && el.text === "Replies until Mon 4:00 PM Chicago time"),
      false,
    );
    assert.equal(
      stripped.elements.some((el) => el.type === "tag" && el.text === "Replies until tomorrow are fine"),
      true,
    );
    assert.equal(
      stripped.elements.some((el) => el.type === "qr" && el.href === "https://forum.example/reply/thread-42"),
      true,
    );
    assert.equal(stripped.elements.some((el) => el.type === "qr" && el.href.includes("/s/")), true);
    const nestedStack = stripped.elements.find((el) => el.type === "stack");
    assert.ok(nestedStack && nestedStack.type === "stack");
    assert.equal(nestedStack.children.length, 1);
  } finally {
    if (previousOrigin === undefined) delete process.env.RECEIPTY_SERVICE_ORIGIN;
    else process.env.RECEIPTY_SERVICE_ORIGIN = previousOrigin;
  }
});

test("decideReplyTarget routes DMs and printer replies without widening audience, guessing households, or leaking names", () => {
  const kitchen = { id: "00000000-0000-4000-8000-000000000011", name: "kitchen", memberUserIds: ["alex", "morgan"] };
  const studio = { id: "00000000-0000-4000-8000-000000000022", name: "studio", memberUserIds: ["sam"] };
  const office = { id: "00000000-0000-4000-8000-000000000033", name: "office", memberUserIds: ["alex"] };
  const baseGroup = {
    groupId: "00000000-0000-4000-8000-000000000099",
    groupName: "Friday Friends",
    senderUserId: "alex",
    senderName: "Alex",
    addressedToUserId: null,
    addressedToName: null,
    viewerCanReadMessage: true,
    viewerAtDestinationPrinter: true,
    viewerInGroup: true,
    groupPrinters: [kitchen, studio],
  };

  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "person",
      viewerUserId: "morgan",
      addressedToUserId: "morgan",
      addressedToName: "Morgan",
    }),
    { kind: "redirect", href: `/groups/${baseGroup.groupId}/people/alex` },
  );

  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "person",
      viewerUserId: "alex",
      addressedToUserId: "morgan",
      addressedToName: "Morgan",
    }),
    { kind: "redirect", href: `/groups/${baseGroup.groupId}/people/morgan` },
  );

  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "person",
      viewerUserId: "alex",
      addressedToUserId: "alex",
      addressedToName: "Alex",
    }),
    { kind: "self-message", groupId: baseGroup.groupId, groupName: "Friday Friends" },
  );

  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "person",
      viewerUserId: "sam",
      addressedToUserId: "morgan",
      addressedToName: "Morgan",
      viewerCanReadMessage: false,
      viewerAtDestinationPrinter: true,
    }),
    { kind: "for-someone-else", addressedToName: "Morgan" },
  );

  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "person",
      viewerUserId: "outsider",
      addressedToUserId: "morgan",
      addressedToName: "Morgan",
      viewerCanReadMessage: false,
      viewerAtDestinationPrinter: false,
      viewerInGroup: false,
      groupPrinters: [],
    }),
    { kind: "no-access" },
  );

  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "person",
      viewerUserId: "morgan",
      addressedToUserId: "morgan",
      addressedToName: "Morgan",
      viewerInGroup: false,
      groupPrinters: [],
    }),
    { kind: "not-in-group" },
  );

  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "person",
      viewerUserId: "morgan",
      addressedToUserId: "morgan",
      addressedToName: "Morgan",
      groupPrinters: [{ id: kitchen.id, name: "kitchen", memberUserIds: ["morgan"] }],
    }),
    { kind: "sender-left-group", departedName: "Alex", groupId: baseGroup.groupId, groupName: "Friday Friends", isDirectMessage: true },
  );

  assert.deepEqual(
    decideReplyTarget({ ...baseGroup, audience: "everyone", viewerUserId: "sam" }),
    { kind: "redirect", href: `/groups/${baseGroup.groupId}?toPrinter=${kitchen.id}` },
  );

  assert.deepEqual(
    decideReplyTarget({ ...baseGroup, audience: "everyone", viewerUserId: "morgan" }),
    { kind: "from-own-printer", groupId: baseGroup.groupId, groupName: "Friday Friends" },
  );

  // Multi-printer sender: a housemate sharing one printer is never redirected to the sender's other household.
  assert.deepEqual(
    decideReplyTarget({ ...baseGroup, audience: "everyone", viewerUserId: "morgan", groupPrinters: [kitchen, office, studio] }),
    { kind: "from-own-printer", groupId: baseGroup.groupId, groupName: "Friday Friends" },
  );

  // Multi-printer sender: another household chooses explicitly instead of guessing alphabetically.
  assert.deepEqual(
    decideReplyTarget({ ...baseGroup, audience: "everyone", viewerUserId: "sam", groupPrinters: [kitchen, office, studio] }),
    {
      kind: "choose-printer",
      senderName: "Alex",
      groupId: baseGroup.groupId,
      groupName: "Friday Friends",
      printers: [
        { id: kitchen.id, name: "kitchen" },
        { id: office.id, name: "office" },
      ],
    },
  );

  assert.deepEqual(
    decideReplyTarget({ ...baseGroup, audience: "everyone", viewerUserId: "sam", groupPrinters: [studio] }),
    { kind: "sender-left-group", departedName: "Alex", groupId: baseGroup.groupId, groupName: "Friday Friends", isDirectMessage: false },
  );

  // Departed household scanning a group receipt that printed on their printer sees not-in-group, not no-access.
  assert.deepEqual(
    decideReplyTarget({
      ...baseGroup,
      audience: "everyone",
      viewerUserId: "sam",
      viewerCanReadMessage: false,
      viewerAtDestinationPrinter: true,
      viewerInGroup: false,
      groupPrinters: [],
    }),
    { kind: "not-in-group" },
  );

  assert.deepEqual(
    decideReplyTarget({ ...baseGroup, audience: "printers", viewerUserId: "sam", viewerCanReadMessage: false }),
    { kind: "no-access" },
  );
});

test("safeNextPath and signInUrl preserve safe app return paths and reject open redirects", () => {
  assert.equal(safeNextPath("/groups/123/people/456"), "/groups/123/people/456");
  assert.equal(safeNextPath("/groups/123?before=abc#frag"), "/groups/123?before=abc");
  assert.equal(safeNextPath("//evil.example/phish"), null);
  assert.equal(safeNextPath("/\\evil.example"), null);
  assert.equal(safeNextPath("https://evil.example/groups/123"), null);
  assert.equal(safeNextPath("/sign-in"), null);
  assert.equal(safeNextPath("/api/health"), null);
  assert.equal(signInUrl("/groups/123"), "/sign-in?next=%2Fgroups%2F123");
  assert.equal(signInUrl("//evil.example"), "/sign-in");
});

test("operator OIDC audience, board status classification, and prefix resolution stay strict", async () => {
  const prevProjectId = process.env.VERCEL_PROJECT_ID;
  const prevOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  const prevVercelEnv = process.env.VERCEL_ENV;
  try {
    delete process.env.VERCEL_ENV;
    process.env.VERCEL_PROJECT_ID = "prj_op_test";
    process.env.RECEIPTY_SERVICE_ORIGIN = "https://receipty.example";
    assert.equal(operatorApiAudience(), "https://receipty.example/api/operator");
    assert.notEqual(operatorApiAudience(), printerEnrollmentAudience());

    let seenAudience = null;
    const status = await authorizeOperator(
      new Request("https://receipty.example/api/operator/printers", {
        headers: { authorization: "Bearer op-token" },
      }),
      {
        verify: async (_token, opts) => {
          seenAudience = opts.audience;
          return { payload: {} };
        },
      },
    );
    assert.equal(status, "verified");
    assert.equal(seenAudience, "https://receipty.example/api/operator");

    assert.equal(classifyBoardStatus({ revokedAt: new Date(), lastSeenAt: new Date(), firstMember: "u1" }), "revoked");
    assert.equal(classifyBoardStatus({ revokedAt: null, lastSeenAt: new Date(), firstMember: "u1" }), "claimed");
    assert.equal(classifyBoardStatus({ revokedAt: null, lastSeenAt: new Date(), firstMember: null }), "awaiting_claim");
    assert.equal(classifyBoardStatus({ revokedAt: null, lastSeenAt: null, firstMember: null }), "never_connected");

    const boards = [
      { deviceId: "11111111-aaaa-4000-8000-000000000001", status: "claimed" },
      { deviceId: "11111111-bbbb-4000-8000-000000000002", status: "revoked" },
    ];
    assert.equal(resolveDevicePrefix(boards, "1111111").outcome, "invalid_prefix");
    assert.equal(resolveDevicePrefix(boards, "11111111").outcome, "ambiguous");
    const matched = resolveDevicePrefix(boards, "11111111-aaaa");
    assert.equal(matched.outcome, "matched");
    assert.equal(matched.board.deviceId, boards[0].deviceId);
  } finally {
    if (prevProjectId === undefined) delete process.env.VERCEL_PROJECT_ID;
    else process.env.VERCEL_PROJECT_ID = prevProjectId;
    if (prevOrigin === undefined) delete process.env.RECEIPTY_SERVICE_ORIGIN;
    else process.env.RECEIPTY_SERVICE_ORIGIN = prevOrigin;
    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;
  }
});

test("firmware OTA signing, session report parsing, and v0.5/rollback eligibility work cleanly", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const metadata = {
    version: "v0.6",
    build: 6,
    bytes: 1_234_567,
    sha256: "a".repeat(64),
  };
  const signature = sign("sha256", Buffer.from(firmwareOtaSigningMessage(metadata)), privateKey).toString("base64url");
  assert.equal(verifyFirmwareReleaseSignature({ ...metadata, signature }, [publicPem]), true);
  assert.equal(verifyFirmwareReleaseSignature({ ...metadata, build: 7, signature }, [publicPem]), false);
  assert.equal(verifyFirmwareReleaseSignature({ ...metadata, signature }, []), false);

  // Session firmware report validation: v0.5 omits both; v0.6 sends paired values; unpaired is rejected.
  assert.deepEqual(parseReportedFirmware({}), {
    firmwareVersion: null,
    firmwareBuild: null,
    failedFirmwareBuild: null,
  });
  assert.deepEqual(parseReportedFirmware({ firmwareVersion: "v0.6", firmwareBuild: 6, failedFirmwareBuild: 7 }), {
    firmwareVersion: "v0.6",
    firmwareBuild: 6,
    failedFirmwareBuild: 7,
  });
  assert.equal(parseReportedFirmware({ firmwareVersion: "v0.6" }), null);
  assert.equal(parseReportedFirmware({ firmwareBuild: 6 }), null);
  assert.equal(parseReportedFirmware({ firmwareVersion: "bad", firmwareBuild: 6 }), null);
  assert.equal(parseReportedFirmware({ firmwareVersion: "v0.6", firmwareBuild: 0 }), null);

  const v6 = { version: "v0.6", build: 6 };
  const v7 = { version: "v0.7", build: 7 };
  const v8 = { version: "v0.8", build: 8 };
  // v0.5 board (firmwareBuild === null) never receives OTA offer.
  assert.equal(
    selectEligibleOtaRelease({ firmwareBuild: null, lastFailedFirmwareBuild: null, targetRelease: v7, activeRelease: v7 }),
    null,
  );
  // Anti-rollback: equal or older build never offered.
  assert.equal(
    selectEligibleOtaRelease({ firmwareBuild: 7, lastFailedFirmwareBuild: null, targetRelease: null, activeRelease: v7 }),
    null,
  );
  assert.equal(
    selectEligibleOtaRelease({ firmwareBuild: 7, lastFailedFirmwareBuild: null, targetRelease: v6, activeRelease: v7 }),
    null,
  );
  // Failed build suppression: build <= lastFailedFirmwareBuild is skipped, newer build is allowed.
  assert.equal(
    selectEligibleOtaRelease({ firmwareBuild: 6, lastFailedFirmwareBuild: 7, targetRelease: null, activeRelease: v7 }),
    null,
  );
  assert.equal(
    selectEligibleOtaRelease({ firmwareBuild: 6, lastFailedFirmwareBuild: 7, targetRelease: null, activeRelease: v8 }),
    v8,
  );
  // Per-board canary target overrides active fleet release.
  assert.equal(
    selectEligibleOtaRelease({ firmwareBuild: 6, lastFailedFirmwareBuild: null, targetRelease: v8, activeRelease: v7 }),
    v8,
  );
});

test("Polarity-aware thresholding preserves 1:1 stroke area on inverted text and emoji", async () => {
  const normal = await renderPrintDocument({
    version: 1,
    theme: "message",
    elements: [{ type: "text", text: "Receipty a e 6 8 9 🎉 ❤️" }],
  });
  const inverted = await renderPrintDocument({
    version: 1,
    theme: "message",
    elements: [{ type: "text", style: "inverted", text: "Receipty a e 6 8 9 🎉 ❤️" }],
  });
  let normalBlack = 0;
  for (let i = 0; i < normal.dots.length; i++) if (normal.dots[i] === 0) normalBlack++;
  // Inside the inverted box (rows 26..height-18, cols 28..548), count white letter dots.
  let invertedWhite = 0;
  for (let y = 24; y < inverted.heightDots - 16; y++) {
    for (let x = 24; x < paperWidthDots - 24; x++) {
      if (inverted.dots[y * paperWidthDots + x] === 255) invertedWhite++;
    }
  }
  const driftRatio = Math.abs(invertedWhite - normalBlack) / normalBlack;
  assert.ok(
    driftRatio < 0.03,
    `expected inverted white dot area (${invertedWhite}) to match normal black dot area (${normalBlack}) within 3%`,
  );
});

test("QR codes enforce 4-module quiet zones, wrap safely in rows, decode across band boundaries, and size deterministically", async () => {
  // Deterministic preview vs real UUID sizing on hidden links (explicit byte mode).
  const prevOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  process.env.RECEIPTY_SERVICE_ORIGIN = "https://receipty.example";
  try {
    const doc = {
      version: 1,
      theme: "message",
      elements: [{ type: "hidden", label: "Reveal", message: "Secret answer" }],
    };
    const preview = await renderPrintDocument(doc);
    const jobA = await renderPrintDocument(doc, "11111111-2222-4333-8444-555555555555");
    const jobB = await renderPrintDocument(doc, "f9e8d7c6-b5a4-4f3e-9d2c-1b0a9f8e7d6c");
    assert.equal(preview.heightDots, jobA.heightDots);
    assert.equal(jobA.heightDots, jobB.heightDots);

    // A version-4 hidden QR inside a row wraps cleanly instead of failing at 160-dot flex basis.
    const inRow = await renderPrintDocument({
      version: 1,
      theme: "message",
      elements: [
        {
          type: "row",
          children: [
            { type: "hidden", label: "Scan", message: "Hidden in row" },
            { type: "text", text: "Beside QR" },
          ],
        },
      ],
    });
    assert.equal(inRow.widthDots, paperWidthDots);
  } finally {
    if (prevOrigin === undefined) delete process.env.RECEIPTY_SERVICE_ORIGIN;
    else process.env.RECEIPTY_SERVICE_ORIGIN = prevOrigin;
  }

  // Decode QR placed inside a tight boxed stack and pushed across the 1024-row ESC/POS band boundary.
  const longText = Array.from({ length: 28 }, (_, i) => `Spacer line ${i + 1} for band crossing check`).join("\n");
  const bandedSlip = await renderPrintDocument({
    version: 1,
    theme: "message",
    frame: "solid",
    elements: [
      { type: "text", text: longText },
      {
        type: "stack",
        style: "boxed",
        children: [{ type: "qr", href: "https://receipty.sh/band-check", label: "Band check", align: "center" }],
      },
    ],
  });
  assert.ok(bandedSlip.heightDots > 1080, `expected slip to cross 1024-row band boundary, got ${bandedSlip.heightDots}`);
  const paper = await renderPaper(encodeEscpos(bandedSlip));
  const rgba = await sharp(paper.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const decoded = jsQR(new Uint8ClampedArray(rgba.data), rgba.info.width, rgba.info.height);
  assert.equal(decoded?.data, "https://receipty.sh/band-check");

  // Lone UTF-16 surrogate in QR URL turns into clean PrintDocumentRenderError (never raw URIError 500).
  await assert.rejects(
    () =>
      renderPrintDocument({
        version: 1,
        theme: "message",
        elements: [{ type: "qr", href: "https://receipty.sh/\uD800", label: "Bad" }],
      }),
    PrintDocumentRenderError,
  );
  // Multi-byte 512-char URL that exceeds 544 dots at 4 dots/module + quiet zone refuses cleanly.
  await assert.rejects(
    () =>
      renderPrintDocument({
        version: 1,
        theme: "message",
        elements: [{ type: "qr", href: "https://receipty.sh/" + "雪".repeat(490), label: "Huge" }],
      }),
    PrintDocumentRenderError,
  );
});

test("Vector checkboxes render distinct empty vs checked boxes and align across wrapped lines", async () => {
  const emptySlip = await renderPrintDocument({
    version: 1,
    theme: "message",
    elements: [{ type: "list", style: "checkbox", items: [{ text: "Milk", done: false }] }],
  });
  const checkedSlip = await renderPrintDocument({
    version: 1,
    theme: "message",
    elements: [{ type: "list", style: "checkbox", items: [{ text: "Milk", done: true }] }],
  });
  const countMarkerDots = (raster) => {
    let black = 0;
    for (let y = 0; y < raster.heightDots; y++) {
      for (let x = 16; x < 48; x++) {
        if (raster.dots[y * paperWidthDots + x] === 0) black++;
      }
    }
    return black;
  };
  const emptyBoxDots = countMarkerDots(emptySlip);
  const checkedBoxDots = countMarkerDots(checkedSlip);
  // 28x28 box with 3-dot border has 28*28 - 22*22 = 300 border dots; checkmark adds > 50 interior black dots.
  assert.equal(emptyBoxDots, 300);
  assert.ok(checkedBoxDots > emptyBoxDots + 50, `expected checked box (${checkedBoxDots}) to have checkmark dots over ${emptyBoxDots}`);
});

test("Rolling-row serpentine Floyd-Steinberg matches full-frame reference across edge widths and tone LUT preserves endpoints", () => {
  const lut = buildDotGainLut(1.45);
  assert.equal(lut[0], 0);
  assert.equal(lut[255], 255);
  assert.ok(lut[128] > 150 && lut[128] < 170, `expected midtone lift near 159, got ${lut[128]}`);

  function fullFrameSerpentine(data, width, height) {
    const levels = Float32Array.from(data);
    const out = Buffer.alloc(paperWidthDots * height, 255);
    const left = Math.floor((paperWidthDots - width) / 2);
    for (let row = 0; row < height; row++) {
      const rev = (row & 1) === 1;
      const dir = rev ? -1 : 1;
      const start = rev ? width - 1 : 0;
      const end = rev ? -1 : width;
      for (let col = start; col !== end; col += dir) {
        const idx = row * width + col;
        const dot = levels[idx] < 128 ? 0 : 255;
        const err = levels[idx] - dot;
        out[row * paperWidthDots + left + col] = dot;
        if (col + dir >= 0 && col + dir < width) levels[idx + dir] += (err * 7) / 16;
        if (row + 1 < height) {
          if (col - dir >= 0 && col - dir < width) levels[idx + width - dir] += (err * 3) / 16;
          levels[idx + width] += (err * 5) / 16;
          if (col + dir >= 0 && col + dir < width) levels[idx + width + dir] += err / 16;
        }
      }
    }
    return out;
  }

  for (const width of [1, 2, 3, 19, 544]) {
    const height = 17;
    const data = new Uint8Array(width * height);
    for (let i = 0; i < data.length; i++) data[i] = (i * 73 + 29) % 256;
    const rolling = ditherSerpentineFloydSteinberg(data, width, height);
    const reference = fullFrameSerpentine(data, width, height);
    assert.deepEqual(rolling, reference, `rolling buffer diverged from full-frame reference at width=${width}`);
  }
});

test("Artwork normalization preserves tall 544px graphics, enforces pixel strictness, eliminates the 15% cliff, and deduplicates/aborts cleanly", async () => {
  // 1. Tall native 544x3200 alternating-line graphic survives normalizeAgentImage + pixel mode with 100% transitions.
  const tallH = 3200;
  const tallRaw = Buffer.alloc(544 * tallH, 255);
  for (let y = 0; y < tallH; y += 2) tallRaw.fill(0, y * 544, (y + 1) * 544);
  const tallPng = await sharp(tallRaw, { raw: { width: 544, height: tallH, channels: 1 } }).png().toBuffer();
  const normalizedTall = await normalizeAgentImage(tallPng, { strictPixel: { maxWidth: 544, maxHeight: 5976 } });
  assert.equal(normalizedTall.ok, true);
  if (normalizedTall.ok) {
    assert.equal(normalizedTall.width, 544);
    assert.equal(normalizedTall.height, tallH);
    const slip = await renderPrintDocument(
      {
        version: 1,
        theme: "message",
        elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000031", alt: "Tall", rendering: "pixel" }],
      },
      undefined,
      undefined,
      async () => normalizedTall.png,
    );
    let transitions = 0;
    const col = 16 + 100;
    for (let y = 17; y < 16 + tallH; y++) {
      if (slip.dots[y * paperWidthDots + col] !== slip.dots[(y - 1) * paperWidthDots + col]) transitions++;
    }
    assert.equal(transitions, tallH - 1, `expected ${tallH - 1} exact transitions, got ${transitions}`);
  }

  // 2. Strict pixel mode rejects 544px artwork on a framed (516px) slip cleanly.
  const framedPixelReject = await normalizeAgentImage(tallPng, { strictPixel: { maxWidth: 516, maxHeight: 5940 } });
  assert.equal(framedPixelReject.ok, false);
  await assert.rejects(
    () =>
      renderPrintDocument(
        {
          version: 1,
          theme: "message",
          frame: "solid",
          elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000031", alt: "Too wide", rendering: "pixel" }],
        },
        undefined,
        undefined,
        async () => tallPng,
      ),
    PrintDocumentRenderError,
  );

  // 3. Cliff-free auto mode: a #ccc (204) grey rectangle prints identical dithered density at 5% and 50% area.
  async function greyPatchCoverage(patchCols) {
    const raw = Buffer.alloc(200 * 100, 255);
    for (let y = 10; y < 90; y++) {
      for (let x = 10; x < 10 + patchCols; x++) raw[y * 200 + x] = 204;
    }
    const png = await sharp(raw, { raw: { width: 200, height: 100, channels: 1 } }).png().toBuffer();
    const slip = await renderPrintDocument(
      {
        version: 1,
        theme: "message",
        elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000032", alt: "Grey" }],
      },
      undefined,
      undefined,
      async () => png,
    );
    let black = 0;
    let total = 0;
    const xEnd = 16 + Math.floor(((10 + patchCols) / 200) * 544) - 8;
    const xStart = 16 + Math.ceil((10 / 200) * 544) + 8;
    for (let y = 50; y < 220; y++) {
      for (let x = xStart; x < xEnd; x++) {
        total++;
        if (slip.dots[y * paperWidthDots + x] === 0) black++;
      }
    }
    return black / total;
  }
  const smallGrey = await greyPatchCoverage(25); // ~10% of image (old code: 0% or 100% cliff)
  const largeGrey = await greyPatchCoverage(140); // ~56% of image
  assert.ok(smallGrey > 0.08 && smallGrey < 0.25, `expected light dithered grey at 10% area, got ${smallGrey}`);
  assert.ok(Math.abs(smallGrey - largeGrey) < 0.04, `expected cliff-free grey parity (${smallGrey} vs ${largeGrey})`);

  // 4. Deduplicated image reads + early height abort + ceil mm reporting on 6001-dot overlong slip.
  let reads = 0;
  const tallBlock = await sharp(Buffer.alloc(544 * 2500, 255), { raw: { width: 544, height: 2500, channels: 1 } })
    .png()
    .toBuffer();
  await assert.rejects(
    () =>
      renderPrintDocument(
        {
          version: 1,
          theme: "message",
          elements: [
            { type: "image", mediaId: "00000000-0000-4000-8000-000000000041", alt: "A", rendering: "pixel" },
            { type: "image", mediaId: "00000000-0000-4000-8000-000000000041", alt: "A2", rendering: "pixel" },
            { type: "image", mediaId: "00000000-0000-4000-8000-000000000042", alt: "B", rendering: "pixel" },
            { type: "image", mediaId: "00000000-0000-4000-8000-000000000043", alt: "C", rendering: "pixel" },
          ],
        },
        undefined,
        undefined,
        async () => {
          reads++;
          return tallBlock;
        },
      ),
    (error) => error instanceof PrintDocumentTooLongError && !/750 mm long/.test(error.message),
  );
  // Media 0041 read once (cached for A2), media 0042 read once and aborts before reading 0043!
  assert.equal(reads, 2);

  // 5. Canonical rendering propagation & idempotency checks.
  const explicitAuto = canonicalizePrintDocument({
    version: 1,
    theme: "message",
    elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000041", alt: "X", rendering: "auto" }],
  });
  assert.equal("rendering" in explicitAuto.elements[0], false);
  const resolvedPixel = resolveUploadedDocument(
    {
      version: 1,
      theme: "message",
      elements: [{ type: "image", uploadIndex: 0, alt: "Chart", rendering: "pixel" }],
    },
    ["00000000-0000-4000-8000-000000000041"],
  );
  assert.equal(resolvedPixel.elements[0].type === "image" && resolvedPixel.elements[0].rendering, "pixel");
  assert.equal(
    sameUploadedSlipStructure(resolvedPixel, {
      version: 1,
      theme: "message",
      elements: [{ type: "image", uploadIndex: 0, alt: "Chart", rendering: "line-art" }],
    }),
    false,
  );
  assert.deepEqual(
    uploadNormalizationOptions(
      { version: 1, theme: "message", frame: "solid", elements: [{ type: "image", uploadIndex: 0, alt: "P", rendering: "pixel" }] },
      0,
    ),
    { strictPixel: { maxWidth: 516, maxHeight: 5940 } },
  );
});

test("truncateToCodeUnits never splits emoji into lone surrogates and keeps excerpts printable", async () => {
  const input = "a".repeat(278) + "🌻!";
  const truncated = truncateToCodeUnits(input, 280);
  assert.equal(truncated.isWellFormed(), true);
  assert.ok(truncated.length <= 280);
  assert.equal(await slipFontPrints(truncated), true);
  const zwjInput = "a".repeat(275) + "👨‍👩‍👧‍👦!";
  const zwjTruncated = truncateToCodeUnits(zwjInput, 280);
  assert.equal(zwjTruncated.isWellFormed(), true);
  assert.equal(await slipFontPrints(zwjTruncated), true);
});

test("composeGroupPrintDocument preserves frames, enforces attribution, appends reply QR, and renders deterministic QR height", async () => {
  const previousOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  const origin = "https://receipty.example";
  process.env.RECEIPTY_SERVICE_ORIGIN = origin;
  try {
    const previewMessageId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const numericHeavyMessageId = "00000000-0000-4000-8000-000000000000";
    const realMessageId = "f9e8d7c6-b5a4-4f3e-9d2c-1b0a9f8e7d6c";
    const composed = composeGroupPrintDocument({
      messageId: previewMessageId,
      senderName: "Alex",
      audienceLabel: "Morgan",
      forOnePerson: true,
      body: {
        version: 1,
        theme: "message",
        frame: "ticket",
        elements: [{ type: "heading", text: "Movie Night", style: "ribbon" }],
      },
    });
    assert.equal(composed.frame, "ticket");
    assert.deepEqual(composed.elements[0], { type: "heading", text: "For Morgan · From Alex" });
    assert.deepEqual(composed.elements[1], { type: "caption", text: "To Morgan" });
    assert.deepEqual(composed.elements[2], { type: "divider" });
    assert.deepEqual(composed.elements[4], { type: "qr", href: `${origin}/reply/${previewMessageId}`, label: "Scan to reply" });
    assert.equal(composed.elements.length, 5);
    assert.equal(printDocumentSchema.safeParse(composed).success, true);

    const [previewRaster, numericRaster, realRaster] = await Promise.all([
      renderPrintDocument(composed),
      renderPrintDocument(
        composeGroupPrintDocument({
          messageId: numericHeavyMessageId,
          senderName: "Alex",
          audienceLabel: "Morgan",
          forOnePerson: true,
          body: { version: 1, theme: "message", frame: "ticket", elements: [{ type: "heading", text: "Movie Night", style: "ribbon" }] },
        }),
      ),
      renderPrintDocument(
        composeGroupPrintDocument({
          messageId: realMessageId,
          senderName: "Alex",
          audienceLabel: "Morgan",
          forOnePerson: true,
          body: { version: 1, theme: "message", frame: "ticket", elements: [{ type: "heading", text: "Movie Night", style: "ribbon" }] },
        }),
      ),
    ]);
    assert.equal(previewRaster.heightDots, numericRaster.heightDots);
    assert.equal(previewRaster.heightDots, realRaster.heightDots);

    const oversized = composeGroupPrintDocument({
      messageId: previewMessageId,
      senderName: "Alex",
      audienceLabel: "Friday Friends",
      forOnePerson: false,
      body: {
        version: 1,
        theme: "message",
        elements: Array.from({ length: 125 }, (_, index) => ({ type: "text", text: `Line ${index}` })),
      },
    });
    assert.equal(printDocumentSchema.safeParse(oversized).success, false);
  } finally {
    if (previousOrigin === undefined) delete process.env.RECEIPTY_SERVICE_ORIGIN;
    else process.env.RECEIPTY_SERVICE_ORIGIN = previousOrigin;
  }
});

test("documentExcerpt excludes hidden payloads and falls back cleanly for image and icon slips", () => {
  const riddleExcerpt = documentExcerpt({
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: "Daily Riddle" },
      { type: "hidden", label: "Scan for answer", message: "SUPER SECRET PUNCHLINE" },
    ],
  });
  assert.equal(riddleExcerpt.includes("Daily Riddle"), true);
  assert.equal(riddleExcerpt.includes("SUPER SECRET PUNCHLINE"), false);

  assert.equal(
    documentExcerpt({
      version: 1,
      theme: "message",
      elements: [{ type: "image", mediaId: "00000000-0000-4000-8000-000000000041", alt: "Pixel cat portrait" }],
    }),
    "Pixel cat portrait",
  );

  assert.equal(
    documentExcerpt({
      version: 1,
      theme: "message",
      elements: [{ type: "icon", icon: "star" }],
    }),
    "Receipt",
  );
});

test("extractDocumentDisclosures collects top-level and nested hidden messages and QR links", () => {
  const disclosures = extractDocumentDisclosures([
    { type: "hidden", label: "Answer", message: "42" },
    {
      type: "stack",
      children: [
        { type: "qr", label: "Recipe", href: "https://example.com/pasta" },
        { type: "hidden", label: "Hint", message: "Use kosher salt" },
      ],
    },
  ]);
  assert.deepEqual(disclosures.hiddenMessages, [
    { label: "Answer", message: "42" },
    { label: "Hint", message: "Use kosher salt" },
  ]);
  assert.deepEqual(disclosures.qrLinks, [{ label: "Recipe", href: "https://example.com/pasta" }]);
});

test("isSupportedVoiceAudioBytes validates WebM, MP4, Ogg, and WAV containers and rejects invalid payloads", () => {
  const webm = new Uint8Array(32);
  webm.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  const mp4 = new Uint8Array(32);
  mp4.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70], 0);
  const ogg = new Uint8Array(32);
  ogg.set([0x4f, 0x67, 0x67, 0x53], 0);
  const wav = new Uint8Array(32);
  wav.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45], 0);

  for (const valid of [webm, mp4, ogg, wav]) {
    assert.equal(isSupportedVoiceAudioBytes(valid), true);
  }

  const png = new Uint8Array(32);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const text = new TextEncoder().encode("not an audio recording at all");
  const oversizedWebm = new Uint8Array(maximumVoiceRecordingBytes + 1);
  oversizedWebm.set([0x1a, 0x45, 0xdf, 0xa3], 0);

  assert.equal(isSupportedVoiceAudioBytes(new Uint8Array(0)), false);
  assert.equal(isSupportedVoiceAudioBytes(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])), false);
  assert.equal(isSupportedVoiceAudioBytes(png), false);
  assert.equal(isSupportedVoiceAudioBytes(text), false);
  assert.equal(isSupportedVoiceAudioBytes(oversizedWebm), false);
});

test("resolveTranscriptionCostUsd uses gateway cost first, falls back to duration, and fails fast otherwise", () => {
  assert.equal(
    resolveTranscriptionCostUsd({ providerMetadata: { gateway: { cost: "0.0012" } }, durationInSeconds: 10 }),
    0.0012,
  );
  assert.equal(
    Math.abs(resolveTranscriptionCostUsd({ providerMetadata: {}, durationInSeconds: 15 }) - 0.001125) < 1e-9,
    true,
  );
  assert.throws(
    () => resolveTranscriptionCostUsd({ providerMetadata: {}, durationInSeconds: undefined }),
    /AI Gateway did not report transcription cost or audio duration/,
  );
});
