import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import jsQR from "jsqr";

const origin = process.argv[2];
if (!origin || new URL(origin).origin !== origin) throw new Error("Pass an exact preview or http://localhost origin");
const local = new URL(origin).hostname === "localhost";
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (!local && (!bypass || new URL(origin).protocol !== "https:" || origin !== process.env.PRINTSWARM_VERIFIED_PREVIEW_ORIGIN))
  throw new Error("Set PRINTSWARM_VERIFIED_PREVIEW_ORIGIN to your verified deployment and supply its bypass");
const headers = { origin };
if (!local) headers["x-vercel-protection-bypass"] = bypass;
const api = origin + "/dev/printers/api";
async function post(data) {
  const response = await fetch(api, { method: "POST", headers: { ...headers, "content-type":"application/json" },
    redirect: "error", body: JSON.stringify(data) });
  assert.equal(response.status, 200, data.action + " HTTP " + response.status);
  if (response.headers.has("set-cookie")) headers.cookie = response.headers.get("set-cookie").split(";")[0];
  return response.json();
}
assert.equal((await fetch(origin + "/dev/printers", {headers, redirect:"error"})).status, 200);
const { id } = await post({ action: "start" });
assert.equal((await post({ action: "tick", id, fault: "normal" })).status, "Queue empty");
const fixture = await readFile(new URL("../fixtures/hosted-qr.escpos", import.meta.url));
assert.equal(createHash("sha256").update(fixture).digest("hex"), "56eea214140b6fab486087dfecf874192cc3e4a8b0a95dabccbb7cfdcd212c1e");
await post({ action: "print", id, fixture: "qr" });
let status;
for (let i = 0; i < 10; i++) {
  status = (await post({ action: "tick", id, fault: "normal" })).status;
  if (status === "Delivered") break;
  await new Promise(resolve => setTimeout(resolve, 1000));
}
assert.equal(status, "Delivered");
const { receipts } = await (await fetch(api, {headers, redirect:"error"})).json();
assert.equal(receipts.length, 1);
const [receipt] = receipts;
assert.equal(receipt.accepted, fixture.length);
assert.equal(receipt.sha256, createHash("sha256").update(fixture).digest("hex"));
assert.equal(receipt.outcome, "Acknowledgment HTTP 204");
const image = await fetch(api + "?receipt=" + receipt.id, {headers, redirect:"error"});
assert.equal(image.status, 200);
assert.ok(image.headers.get("x-paper-cuts"));
const png = Buffer.from(await image.arrayBuffer());
const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
assert.equal(info.width, 576);
assert.equal(info.height, Number(image.headers.get("x-paper-cuts")));
for (let y = 0; y < 1024; y++) for (let x = 0; x < 576; x++) {
  const black = fixture[10 + y * 72 + Math.floor(x / 8)] & (1 << (7 - (x % 8)));
  assert.equal(data[(y * 576 + x) * 4], black ? 0 : 255);
}
const qr = jsQR(new Uint8ClampedArray(data), info.width, info.height);
assert.equal(qr?.data, "https://example.org/#printswarm-ACE8351C");
assert.equal((await post({ action:"tick", id, fault:"normal" })).status, "Queue empty");
console.log("PASS  Signed device, queued reference receipt, 84,748 accepted bytes, 589,824 raster dots, readable QR, cut and empty final poll.");

if (process.argv.includes("--faults")) {
  async function untilJob(printer, fault = "normal") {
    for (let i = 0; i < 18; i++) {
      const result = await post({action:"tick",id:printer,fault});
      if (result.status !== "Queue empty") return result.status;
      await new Promise(r => setTimeout(r,1000));
    }
    throw new Error("Expected receipt never appeared");
  }
  async function copies(printer) {
    return (await (await fetch(api, {headers, redirect:"error"})).json()).receipts.filter(r => r.device_id === printer);
  }
  async function replay(fault, firstOutcome, firstLength) {
    const {id} = await post({action:"start"});
    await post({action:"print",id,fixture:"bands"});
    assert.equal(await untilJob(id,fault),firstOutcome);
    assert.equal((await copies(id))[0].accepted,firstLength);
    await new Promise(r => setTimeout(r,121000));
    if (fault === "drop-response") {
      assert.equal((await post({action:"tick",id,fault:"normal"})).status,"Queue empty");
      assert.equal((await copies(id)).length,1);
    } else {
      assert.equal(await untilJob(id),"Delivered");
      const attempts = await copies(id);
      assert.equal(attempts.length,2);
      assert.equal(attempts[0].accepted,73746);
    }
    console.log("PASS ",fault);
  }
  async function waitingPaper(state) {
    const {id} = await post({action:"start"});
    await post({action:"paper",id,state});
    await post({action:"print",id,fixture:"short"});
    assert.equal(await untilJob(id),"Delivered");
    const [held] = await copies(id);
    assert.equal(held.visible,false);
    assert.equal(held.accepted,55);
    await post({action:"paper",id,state:"ready"});
    const released = await copies(id);
    assert.equal(released.length,1);
    assert.equal(released[0].visible,true);
    console.log("PASS ",state,"releases one accepted slip");
  }
  async function expiry() {
    const {id} = await post({action:"start"});
    await post({action:"paper",id,state:"disconnected"});
    await post({action:"print",id,fixture:"expiring"});
    await post({action:"print",id,fixture:"bands"});
    assert.equal((await post({action:"tick",id,fault:"normal"})).status,"Printer disconnected");
    await new Promise(r => setTimeout(r,65000));
    await post({action:"paper",id,state:"ready"});
    assert.equal(await untilJob(id),"Delivered");
    assert.equal((await copies(id))[0].accepted,73746);
    assert.equal((await post({action:"tick",id,fault:"normal"})).status,"Queue empty");
    console.log("PASS  Offline expiry delivered only the fresh receipt");
  }
  await Promise.all([replay("disconnect","Transfer interrupted",14336),replay("drop-request","Acknowledgment request dropped",73746),
    replay("drop-response","Acknowledgment response lost",73746),waitingPaper("open"),waitingPaper("empty"),expiry()]);
}
