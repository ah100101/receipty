import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import jsQR from "jsqr";

// End-to-end checks for virtual printers, driven the way the station page drives them: this script
// holds each printer's state and sends it with every request. Against a preview, run it through
// `pnpm exec vercel env run --` so your development token can pass Vercel's login.
const origin = process.argv[2];
if (!origin || new URL(origin).origin !== origin) throw new Error("Pass an exact preview or http://localhost origin");
const headers = { origin };
if (new URL(origin).hostname !== "localhost") {
  if (new URL(origin).protocol !== "https:" || !new URL(origin).hostname.endsWith(".vercel.app"))
    throw new Error("Pass a preview's https://….vercel.app branch address");
  if (!process.env.VERCEL_OIDC_TOKEN) throw new Error("Run this through `pnpm exec vercel env run --` so it has your development token");
  headers["x-vercel-trusted-oidc-idp-token"] = process.env.VERCEL_OIDC_TOKEN;
}
const api = origin + "/dev/printers/api";
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function send(data) {
  return fetch(api, { method: "POST", headers: { ...headers, "content-type": "application/json" }, redirect: "error", body: JSON.stringify(data) });
}
async function post(data) {
  const response = await send(data);
  assert.equal(response.status, 200, data.action + " HTTP " + response.status);
  return response.json();
}
async function startPrinter() {
  return { printer: (await post({ action: "start" })).printer, receipts: [] };
}
async function tick(board, fault = "normal") {
  const result = await post({ action: "tick", printer: board.printer, fault });
  board.printer = result.printer;
  board.receipts.push(...result.receipts);
  return result.status;
}
async function print(board, fixture) {
  return (await post({ action: "print", printer: board.printer, fixture })).status;
}

assert.equal((await fetch(origin + "/dev/printers", { headers, redirect: "error" })).status, 200);
const board = await startPrinter();
assert.equal(await tick(board), "Queue empty");
const fixture = await readFile(new URL("../fixtures/hosted-qr.escpos", import.meta.url));
assert.equal(sha256(fixture), "56eea214140b6fab486087dfecf874192cc3e4a8b0a95dabccbb7cfdcd212c1e");
assert.equal(await print(board, "qr"), "Queued");
let status;
for (let i = 0; i < 10; i++) {
  status = await tick(board);
  if (status === "Delivered") break;
  await sleep(1000);
}
assert.equal(status, "Delivered");
assert.equal(board.receipts.length, 1);
const [receipt] = board.receipts;
assert.equal(receipt.acceptedBytes, fixture.length);
assert.equal(receipt.sha256, sha256(fixture));
assert.equal(receipt.outcome, "Acknowledgment HTTP 204");
const { data, info } = await sharp(Buffer.from(receipt.paper.png, "base64")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
assert.equal(info.width, 576);
assert.deepEqual(receipt.paper.cuts, [info.height]);
for (let y = 0; y < 1024; y++) for (let x = 0; x < 576; x++) {
  const black = fixture[10 + y * 72 + Math.floor(x / 8)] & (1 << (7 - (x % 8)));
  assert.equal(data[(y * 576 + x) * 4], black ? 0 : 255);
}
const qr = jsQR(new Uint8ClampedArray(data), info.width, info.height);
assert.equal(qr?.data, "https://example.org/#printswarm-ACE8351C");
assert.equal(await tick(board), "Queue empty");
console.log("PASS  Signed device, queued reference receipt, 84,748 accepted bytes, 589,824 raster dots, readable QR, cut and empty final poll.");

const stranger = await startPrinter();
const forged = await send({ action: "print", printer: { ...board.printer, privateKey: stranger.printer.privateKey }, fixture: "short" });
assert.equal(forged.status, 404);
console.log("PASS  A printer's queue refuses another printer's key.");

if (process.argv.includes("--faults")) {
  async function untilJob(printer, fault = "normal") {
    for (let i = 0; i < 18; i++) {
      const result = await tick(printer, fault);
      if (result !== "Queue empty") return result;
      await sleep(1000);
    }
    throw new Error("Expected receipt never appeared");
  }
  async function replay(fault, firstOutcome, firstLength) {
    const printer = await startPrinter();
    await print(printer, "bands");
    assert.equal(await untilJob(printer, fault), firstOutcome);
    assert.equal(printer.receipts[0].acceptedBytes, firstLength);
    await sleep(121000);
    if (fault === "drop-response") {
      assert.equal(await tick(printer), "Queue empty");
      assert.equal(printer.receipts.length, 1);
    } else {
      assert.equal(await untilJob(printer), "Delivered");
      assert.equal(printer.receipts.length, 2);
      assert.equal(printer.receipts[1].acceptedBytes, 73746);
    }
    console.log("PASS ", fault);
  }
  async function waitingPaper(state) {
    const printer = await startPrinter();
    printer.printer.paperState = state;
    await print(printer, "short");
    assert.equal(await untilJob(printer), "Delivered");
    const [held] = printer.receipts;
    assert.equal(held.visible, false);
    assert.equal(held.acceptedBytes, 53);
    printer.printer.paperState = "ready";
    assert.equal(await tick(printer), "Queue empty");
    assert.equal(printer.receipts.length, 1);
    console.log("PASS ", state, "holds one accepted slip until the printer is ready");
  }
  async function expiry() {
    const printer = await startPrinter();
    printer.printer.paperState = "disconnected";
    await print(printer, "expiring");
    await print(printer, "bands");
    assert.equal(await tick(printer), "Printer disconnected");
    await sleep(65000);
    printer.printer.paperState = "ready";
    assert.equal(await untilJob(printer), "Delivered");
    assert.equal(printer.receipts[0].acceptedBytes, 73746);
    assert.equal(await tick(printer), "Queue empty");
    console.log("PASS  Offline expiry delivered only the fresh receipt");
  }
  await Promise.all([replay("disconnect", "Transfer interrupted", 14336), replay("drop-request", "Acknowledgment request dropped", 73746),
    replay("drop-response", "Acknowledgment response lost", 73746), waitingPaper("open"), waitingPaper("empty"), expiry()]);
}
