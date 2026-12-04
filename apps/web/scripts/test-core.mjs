import assert from "node:assert/strict";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import test from "node:test";
import {
  encryptWebPushPayload,
  isAllowedPushEndpoint,
  isValidPushDestination,
  maximumPushPayloadBytes,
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
import { normalizedPrinterName, validQuietHours } from "@receipty/shared/printer-identity";
import { parseTaskLine } from "@receipty/shared/todo-limits";
import { formatInstant } from "../lib/household/clock-time.ts";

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
