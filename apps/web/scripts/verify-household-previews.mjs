// Pass two operator-verified deployment origins and IDs from the linked, protected Vercel project.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import postgres from "postgres";
import sharp from "sharp";
import jsQR from "jsqr";

const [originA, idA, originB, idB] = process.argv.slice(2);
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const db = postgres(process.env.DATABASE_URL_UNPOOLED, { max: 1 });
if (!bypass || !process.env.DATABASE_URL_UNPOOLED || idA === idB || originA === originB)
  throw new Error("Supply two protected previews, their database and the operator bypass.");
function preview(origin, id) {
  const url = new URL(origin);
  if (url.origin !== origin || url.protocol !== "https:" || !/^dpl_[a-zA-Z0-9]+$/.test(id))
    throw new Error("Use the exact verified HTTPS deployment origin and deployment ID.");
  return { origin, schema: "ps_preview_" + createHash("sha256").update(id).digest("hex").slice(0, 32) };
}
const a = preview(originA, idA),
  b = preview(originB, idB);
const authTables = [
  "household_user",
  "household_passkey",
  "household_session",
  "household_verification",
  "printer_claim",
  "printer_member",
];
async function counts(schema) {
  const result = {};
  for (const table of authTables) {
    const qualified = schema + "." + table;
    if (!(await db`select to_regclass(${qualified}) as relation`)[0].relation) {
      assert.equal(schema, "public", "Expected preview migration");
      continue;
    }
    result[table] = (await db`select count(*)::int as n from ${db(qualified)}`)[0].n;
  }
  return result;
}

let browser;
async function joinFromPaper(target, neighbor) {
  const untouched = await counts(neighbor.schema);
  const before = await counts(target.schema);
  const context = await browser.newContext();
  const headers = { "x-vercel-protection-bypass": bypass, origin: target.origin };
  const api = target.origin + "/dev/printers/api";
  async function station(body) {
    const response = await context.request.post(api, { headers, data: body, maxRedirects: 0 });
    assert.equal(response.status(), 200, "Virtual station " + body.action);
    return response.json();
  }
  const { id } = await station({ action: "start" });
  assert.equal(
    (await station({ action: "claim", id, requestId: randomUUID() })).status,
    "Claim slip requested",
  );
  let receipt;
  for (let i = 0; i < 12 && !receipt; i++) {
    await station({ action: "tick", id, fault: "normal" });
    const listing = await context.request.get(api, { headers, maxRedirects: 0 });
    receipt = (await listing.json()).receipts.find((row) => row.device_id === id && row.visible);
    if (!receipt) await delay(1000);
  }
  assert.ok(receipt, "Printer received its queued paper");
  const image = await context.request.get(api + "?receipt=" + receipt.id, { headers, maxRedirects: 0 });
  assert.equal(image.status(), 200);
  const { data, info } = await sharp(await image.body())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const qr = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  assert.ok(
    qr && new URL(qr.data).origin === target.origin && new URL(qr.data).hash.length === 44,
    "Same-origin household QR",
  );
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === target.origin
      ? route.continue({
          headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass },
        })
      : route.abort(),
  );
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const optionRead = Promise.withResolvers();
  await page.route("**/api/auth/passkey/verify-registration", async (route) => {
    try {
      assert.ok((await counts(target.schema)).household_verification > before.household_verification);
      assert.deepEqual(await counts(neighbor.schema), untouched);
      optionRead.resolve();
      await route.continue({
        headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass },
      });
    } catch (error) {
      optionRead.reject(error);
      await route.abort();
    }
  });
  await page.goto(qr.data);
  await page.getByLabel("Display name").fill("Household check");
  await page.getByRole("button", { name: "Create passkey and claim" }).click();
  await Promise.race([
    Promise.all([optionRead.promise, page.waitForURL("**/welcome")]),
    page
      .locator("main [role=alert]")
      .waitFor()
      .then(async () => {
        throw new Error(
          "Claim confirmation failed: " + (await page.locator("main [role=alert]").innerText()),
        );
      }),
  ]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL("**/console");
  const saved = await counts(target.schema);
  for (const table of authTables.filter((name) => name !== "household_verification"))
    assert.equal(saved[table], before[table] + 1, table);
  assert.deepEqual(await counts(neighbor.schema), untouched);
  const printerPath = new URL(page.url()).pathname;
  const session = (await context.cookies()).find((cookie) => cookie.name.includes("session_token"));
  assert.ok(session);
  const denied = await fetch(neighbor.origin + "/account", {
    headers: { "x-vercel-protection-bypass": bypass, cookie: session.name + "=" + session.value },
    redirect: "manual",
  });
  assert.ok([303, 307].includes(denied.status));
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  assert.deepEqual(
    credentials.map((c) => c.rpId),
    [new URL(target.origin).hostname],
  );
  await page.goto(target.origin + "/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/" || url.pathname === "/setup");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await Promise.race([
    page.waitForURL(target.origin + printerPath),
    page
      .locator("main [role=alert]")
      .waitFor()
      .then(async () => {
        throw new Error(
          "Return sign-in failed: " + (await page.locator("main [role=alert]").innerText()),
        );
      }),
  ]);
  // Use the same authenticator at the neighboring origin after a successful sign-in here.
  await page.route(neighbor.origin + "/**", (route) =>
    route.continue({
      headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass },
    }),
  );
  await page.goto(neighbor.origin);
  const isolated = await page.evaluate(async () => {
    const response = await fetch("/api/auth/passkey/generate-authenticate-options");
    if (!response.ok) throw new Error("Could not obtain sign-in options at the second origin.");
    const options = await response.json();
    const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
    try {
      await navigator.credentials.get({ publicKey, signal: AbortSignal.timeout(2000) });
      return false;
    } catch (error) {
      return ["TimeoutError", "NotAllowedError", "AbortError"].includes(error.name);
    }
  });
  assert.ok(isolated, "A credential registered by the first preview must not sign at the second");
  await context.close();
}
try {
  for (const { origin } of [a, b]) {
    const probe = await fetch(origin + "/api/health", { redirect: "manual" });
    const login = probe.headers.get("location");
    assert.ok(
      probe.status === 401 ||
        (probe.status === 302 && login && new URL(login).origin === "https://vercel.com"),
      "Expected Deployment Protection",
    );
  }
  const baseline = await counts("public");
  browser = await chromium.launch({ channel: process.env.PRINTSWARM_BROWSER_CHANNEL });
  await joinFromPaper(a, b);
  await joinFromPaper(b, a);
  assert.deepEqual(await counts("public"), baseline);
  console.log(
    "PASS  Two protected previews delivered readable paper over their real queues, admitted and reauthenticated their own users, and isolated database writes and sessions.",
  );
} catch (error) {
  // Playwright navigation errors include the current URL, whose fragment can contain a claim.
  throw new Error(String(error.message).replace(/#[\w-]{43}/g, "#[redacted]"));
} finally {
  await browser?.close();
  await db.end();
}
