// A disposable database, a real Next server and two independent WebAuthn authenticators.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import EmbeddedPostgres from "embedded-postgres";
import { chromium } from "playwright";
import postgres from "postgres";
import sharp from "sharp";
import jsQR from "jsqr";
import { renderPaper } from "../lib/virtual-printer/paper.ts";
import { createTestPrinterClient } from "./test-printer-client.mjs";

async function unusedPort() {
  const socket = net.createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}
const directory = await mkdtemp(join(tmpdir(), "printswarm-household-"));
const password = randomBytes(32).toString("hex");
const dbPort = await unusedPort();
const port = await unusedPort();
const origin = "http://localhost:" + port;
const url = `postgres://postgres:${password}@127.0.0.1:${dbPort}/postgres`;
const cluster = new EmbeddedPostgres({
  databaseDir: join(directory, "database"),
  port: dbPort,
  password,
  authMethod: "scram-sha-256",
  autoRehydrateSymlinks: true,
  postgresFlags: ["-h", "127.0.0.1", "-k", directory],
  onLog: (message) => {
    if (/FATAL|PANIC/.test(message)) process.stderr.write(message);
  },
});
const db = postgres(url);
const env = {
  ...process.env,
  DATABASE_URL: url,
  DATABASE_URL_UNPOOLED: url,
  PRINTSWARM_PROTOTYPE: "0",
  PRINTSWARM_MODE: "service",
  PRINTSWARM_SERVICE_ORIGIN: origin,
  BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"),
  NEXT_TELEMETRY_DISABLED: "1",
};
delete env.VERCEL;
delete env.VERCEL_ENV;
delete env.PRINTSWARM_LOCAL_PRINTER;
let server, browser;
const device = createTestPrinterClient(origin, env);

async function slipFor(printer) {
  const [row] =
    await db`select c.id, j.escpos_bytes from printer_claim c join printer_ownership p on c.period_id = p.id
    join print_job j on j.id = c.print_job_id
    where p.device_id = ${printer.deviceId} and c.replaced_at is null`;
  const link = await readPrintedUrl(row.escpos_bytes);
  assert.ok(link.startsWith(origin + "/claim/" + row.id + "#"));
  return link;
}
async function readPrintedUrl(bytes) {
  const { png } = await renderPaper(bytes);
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const qr = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  assert.ok(qr, "The printed QR must be scannable");
  return qr.data;
}
async function newPrinter() {
  const printer = device.newPrinter();
  assert.equal((await device.post("enroll", device.enrollment(printer))).status, 204);
  const token = await device.authenticate(printer);
  assert.equal((await device.post("claim", {}, token)).status, 204);
  return { printer, token, slip: await slipFor(printer) };
}
const authenticator = {
  protocol: "ctap2",
  transport: "internal",
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true,
};
async function newPerson() {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: authenticator,
  });
  return { page, context, cdp, authenticatorId };
}
// Pages stream their content, so a missing or forbidden page answers 200 and renders the not-found screen.
async function assertUnavailable(context, url) {
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("heading", { name: "Page unavailable" }).waitFor();
  assert.equal(await page.getByText("People at this printer").count(), 0);
  await page.close();
}
async function signOut(person) {
  await person.page.goto(origin + "/account");
  await person.page.getByRole("button", { name: "Sign out" }).click();
  await person.page.getByRole("button", { name: "Sign in with a passkey" }).waitFor();
}
async function signIn(person) {
  await person.page.goto(origin);
  await person.page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await Promise.race([
    person.page.waitForURL((url) => url.pathname === "/account" || url.pathname.endsWith("/console")),
    person.page
      .locator("main [role=alert]")
      .waitFor()
      .then(async () => {
        throw new Error(
          "Return sign-in failed: " + (await person.page.locator("main [role=alert]").innerText()),
        );
      }),
  ]);
}
try {
  await cluster.initialise();
  await cluster.start();
  execFileSync(process.execPath, ["scripts/migrate.mjs"], { env, stdio: "inherit" });
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", "localhost", "--port", String(port)],
    { env, stdio: ["ignore", "ignore", "pipe"] },
  );
  // The storage-failure case deliberately produces a database error with bound auth parameters.
  server.stderr.resume();
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("Household test server exited");
    if ((await fetch(origin + "/api/health").catch(() => null))?.ok) break;
    await delay(100);
  }
  assert.equal(
    (await fetch(origin + "/api/auth/passkey/generate-register-options?context=claim")).status,
    403,
  );
  const first = await newPrinter();
  const replacing = { replacementRequest: randomUUID() };
  assert.equal((await device.post("claim", replacing, first.token)).status, 204);
  const slip = await slipFor(first.printer);
  assert.notEqual(slip, first.slip);
  assert.equal((await device.post("claim", replacing, first.token)).status, 204);
  assert.equal(await slipFor(first.printer), slip);
  browser = await chromium.launch({ channel: process.env.PRINTSWARM_BROWSER_CHANNEL });
  const people = await Promise.all([newPerson(), newPerson()]);
  await people[0].page.goto(first.slip);
  await people[0].page.getByRole("heading", { name: "This slip has expired" }).waitFor();
  const storageFailure = await newPerson();
  const cancellation = storageFailure.page;
  await cancellation.goto(slip);
  await cancellation.getByLabel("Display name").fill("Jo");
  await cancellation.evaluate(() => {
    const create = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = (options) => {
      navigator.credentials.create = create;
      return Promise.reject(new DOMException("User cancelled", "NotAllowedError"));
    };
  });
  await cancellation.getByRole("button", { name: "Create passkey and claim" }).click();
  await cancellation.locator("main [role=alert]").waitFor();
  assert.equal(await cancellation.getByLabel("Display name").inputValue(), "Jo");
  assert.equal((await db`select id from household_user`).length, 0);
  // Roll back a failed credential write after verification. The original slip remains usable.
  await db`alter table household_passkey add constraint simulated_storage_failure check (false) not valid`;
  await cancellation.getByRole("button", { name: "Create passkey and claim" }).click();
  await cancellation.locator("main [role=alert]").waitFor();
  await db`alter table household_passkey drop constraint simulated_storage_failure`;
  assert.equal((await db`select id from household_user`).length, 0);
  assert.equal(
    (await db`select redeemed_by from printer_claim where replaced_at is null`)[0].redeemed_by,
    null,
  );
  await storageFailure.context.close();
  // Both users finish the real WebAuthn ceremony before either browser can confirm the claim.
  const ready = Promise.withResolvers();
  let verified = 0;
  await Promise.all(
    people.map(async ({ page }) => {
      await page.route("**/api/auth/passkey/verify-registration", async (route) => {
        const response = await route.fetch();
        if (response.status() !== 200 || ++verified === 2) ready.resolve();
        await ready.promise;
        await route.fulfill({ response });
      });
      await page.goto(slip);
      await page.getByLabel("Display name").fill("Jo");
      await page.getByRole("button", { name: "Create passkey and claim" }).click();
      await Promise.race([page.waitForURL("**/welcome"), page.locator("main [role=alert]").waitFor()]);
      await page.unroute("**/api/auth/passkey/verify-registration");
    }),
  );
  const winner = people.find((person) => person.page.url().endsWith("/welcome"));
  const other = people.find((person) => person !== winner);
  if (!winner) {
    for (const person of people)
      console.error(
        "Claim result",
        await person.page.locator("main").innerText(),
        (await person.context.cookies()).map((cookie) => cookie.name),
      );
    console.error("Verified registrations", verified);
  }
  assert.ok(winner && other);
  assert.match(await other.page.locator("main [role=alert]").innerText(), /no longer/);
  const [owner] =
    await db`select id, first_member from printer_ownership where device_id = ${first.printer.deviceId}`;
  assert.equal((await db`select * from printer_member`).length, 1);
  assert.equal((await db`select distinct user_id from household_passkey`).length, 2);
  await winner.page.getByLabel("Printer name").fill("Kitchen");
  await winner.page.getByRole("button", { name: "Continue" }).click();
  await winner.page.waitForURL("**/console");
  // Printer names are saved in lower case.
  await winner.page.getByText("kitchen", { exact: true }).waitFor();
  const oldCookies = await winner.context.cookies();
  await Promise.all(people.map(signOut));
  const former = await browser.newContext();
  await former.addCookies(oldCookies);
  const denied = await former.newPage();
  await denied.goto(origin + "/printers/" + owner.id + "/console");
  await denied.getByRole("button", { name: "Sign in with a passkey" }).waitFor();
  // The check runs in service mode, where the signed-out home page is the setup page.
  assert.equal(new URL(denied.url()).pathname, "/setup");
  await former.close();
  await Promise.all(people.map(signIn));
  assert.ok(winner.page.url().endsWith("/console"));
  assert.ok(other.page.url().endsWith("/account"));
  await assertUnavailable(other.context, origin + "/printers/" + owner.id + "/console?viewer=alex&scenario=normal");
  await winner.page.goto(slip);
  await winner.page.getByRole("link", { name: "Open printer" }).waitFor();
  assert.equal((await device.post("claim", { replacementRequest: randomUUID() }, first.token)).status, 409);
  const second = await newPrinter();
  await other.page.goto(second.slip);
  await other.page.getByRole("button", { name: "Claim as Jo" }).click();
  await other.page.waitForURL("**/welcome");
  await assertUnavailable(winner.context, other.page.url().replace(/welcome$/, "console"));
  // A person can lose access while the welcome form is still open.
  const [secondPeriod] =
    await db`select id, first_member from printer_ownership where device_id = ${second.printer.deviceId}`;
  await db`delete from printer_member where period_id = ${secondPeriod.id}`;
  await other.page.getByLabel("Printer name").fill("Should not be saved");
  await other.page.getByRole("button", { name: "Continue" }).click();
  await other.page.locator("main [role=alert]").waitFor();
  assert.notEqual(
    (await db`select name from printer_ownership where id = ${secondPeriod.id}`)[0].name,
    "Should not be saved",
  );
  const interrupted = await newPerson();
  const fresh = await newPrinter();
  const claimPath = new URL(fresh.slip).pathname;
  const actions = origin + claimPath;
  let claimPostCount = 0;
  await interrupted.page.route(actions, async (route) => {
    if (route.request().method() === "POST" && ++claimPostCount === 2) await route.abort();
    else await route.continue();
  });
  await interrupted.page.goto(fresh.slip);
  await interrupted.page.getByLabel("Display name").fill("Sam");
  await interrupted.page.getByRole("button", { name: "Create passkey and claim" }).click();
  await interrupted.page.locator("main [role=alert]").waitFor();
  assert.equal(
    (await db`select first_member from printer_ownership where device_id = ${fresh.printer.deviceId}`)[0]
      .first_member,
    null,
  );
  await interrupted.page.unroute(actions);
  await signOut(interrupted);
  await interrupted.page.goto(fresh.slip);
  await interrupted.page.getByRole("button", { name: "Use an existing account" }).click();
  await interrupted.page.route(actions, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch(); // Commit the confirmation, then drop the response.
    await route.abort();
  });
  await interrupted.page.getByRole("button", { name: "Sign in and claim" }).click();
  await interrupted.page.locator("main [role=alert]").waitFor();
  await interrupted.page.unroute(actions);
  await interrupted.page.getByRole("button", { name: "Finish claim" }).click();
  await interrupted.page.waitForURL("**/welcome");
  const [members] =
    await db`select count(*)::int as n from printer_member m join printer_ownership p on p.id = m.period_id
    where p.device_id = ${fresh.printer.deviceId}`;
  assert.equal(members.n, 1);
  const racing = await newPrinter();
  await winner.page.goto(racing.slip);
  const [replacement] = await Promise.all([
    device.post("claim", { replacementRequest: randomUUID() }, racing.token),
    winner.page.getByRole("button", { name: "Claim as Jo" }).click(),
  ]);
  if (replacement.status === 204) {
    await winner.page.locator("main [role=alert]").waitFor();
    assert.equal(
      (await db`select first_member from printer_ownership where device_id = ${racing.printer.deviceId}`)[0]
        .first_member,
      null,
    );
  } else {
    assert.equal(replacement.status, 409);
    await winner.page.waitForURL("**/welcome");
  }
  const revoked = await newPrinter();
  await db`update device_registration set revoked_at = now() where device_id = ${revoked.printer.deviceId}`;
  await assertUnavailable(winner.context, revoked.slip);
  const third = await newPrinter();
  await db`update printer_claim set expires_at = now() where id = ${new URL(third.slip).pathname.split("/").pop()}`;
  await winner.page.goto(third.slip);
  await winner.page.getByRole("heading", { name: "This slip has expired" }).waitFor();
  await winner.page.goto(origin + "/account");
  await winner.cdp.send("WebAuthn.removeVirtualAuthenticator", {
    authenticatorId: winner.authenticatorId,
  });
  await winner.cdp.send("WebAuthn.addVirtualAuthenticator", { options: authenticator });
  await winner.page.getByRole("button", { name: "Add a passkey" }).click();
  await winner.page.getByText("2 passkeys saved").waitFor();
  await signOut(winner);
  await signIn(winner);
  if (winner.page.url().endsWith("/account"))
    await winner.page.getByRole("link", { name: "kitchen" }).click();
  await winner.page.getByText("kitchen", { exact: true }).waitFor();
  // The virtual printer hands the queued invitation bytes to a different browser and passkey.
  async function printInvitation(person) {
    await person.page.getByRole("button", { name: "Print invitation" }).click();
    await person.page.getByText("Invitation queued.", { exact: false }).waitFor();
    const token = await device.authenticate(first.printer);
    const poll = await device.post("poll", {}, token);
    assert.equal(poll.status, 200);
    const job = await device.post("download", await poll.json(), token);
    assert.equal(job.status, 200);
    const address = await readPrintedUrl(Buffer.from(await job.arrayBuffer()));
    const ack = await device.post("acknowledge", { lease: job.headers.get("x-printswarm-lease") }, token);
    assert.equal(ack.status, 204);
    assert.ok(address.startsWith(origin + "/printers/" + owner.id + "/member-invites/"));
    return address;
  }
  const consolePath = origin + "/printers/" + owner.id + "/console";
  const invite = await printInvitation(winner);
  await winner.page.goto(invite);
  await winner.page.getByRole("heading", { name: "You’re already a member" }).waitFor();
  await winner.page.getByRole("link", { name: "Open printer" }).click();
  const guest = await newPerson();
  await guest.page.goto(invite);
  await guest.page.getByLabel("Display name").fill("Housemate");
  await guest.page.getByRole("button", { name: "Create passkey and join" }).click();
  await guest.page.waitForURL(consolePath);
  await guest.page.getByText("Housemate (you)", { exact: true }).waitFor();
  await winner.page.reload();
  await winner.page.getByText("Housemate", { exact: true }).waitFor();
  await other.page.goto(invite);
  await other.page.getByRole("heading", { name: "Invitation used" }).waitFor();
  await assertUnavailable(other.context, consolePath);
  await signOut(guest);
  await signIn(guest);
  await guest.page.waitForURL(consolePath);
  await guest.page.goto(origin);
  await guest.page.waitForURL(origin + "/setup");
  await guest.page.goto(consolePath);
  const fromGuest = await printInvitation(guest);
  const stale = await guest.context.newPage();
  await stale.goto(consolePath);
  await guest.page.getByRole("button", { name: "Leave printer" }).click();
  await guest.page.getByRole("dialog").getByRole("button", { name: "Leave printer" }).click();
  await guest.page.waitForURL(origin + "/account");
  await guest.page.goto(origin);
  await guest.page.waitForURL(origin + "/setup");
  await assertUnavailable(guest.context, consolePath);
  await stale.getByRole("button", { name: "Print invitation" }).click();
  await stale.locator("main [role=alert]").waitFor();
  await stale.close();
  await guest.page.goto(invite);
  await guest.page.getByRole("heading", { name: "Invitation used" }).waitFor();
  await other.page.goto(fromGuest);
  await other.page.getByRole("heading", { name: "This slip has expired" }).waitFor();
  await winner.page.reload();
  await winner.page.getByText("Jo (you)", { exact: true }).waitFor();
  assert.equal(await winner.page.getByText("Housemate", { exact: true }).count(), 0);
  const freshInvite = await printInvitation(winner);
  await guest.page.goto(freshInvite);
  await guest.page.getByRole("button", { name: "Join as Housemate" }).click();
  await guest.page.waitForURL(consolePath);
  const [joined] =
    await db`select first_member, (select count(*)::int from printer_member where period_id = p.id) as members from printer_ownership p where id = ${owner.id}`;
  assert.equal(joined.first_member, owner.first_member);
  assert.equal(joined.members, 2);
  console.log(
    "PASS  Printed invitation, separate passkeys, single use, self-removal, owner access and rejoining.",
  );
  console.log(
    "PASS  Claim race, replacement, expiry, session revocation, isolation, return sign-in, existing accounts and spare passkeys.",
  );
} catch (error) {
  throw new Error(String(error.message).replace(/#[\w-]{43}/g, "#[redacted]"));
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const ended = once(server, "exit");
    server.kill();
    await ended;
  }
  await db.end();
  await cluster.stop();
  await rm(directory, { recursive: true, force: true });
}
