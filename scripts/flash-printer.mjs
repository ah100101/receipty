// Adds a printer to a Receipty deployment: `pnpm flash-printer`, or `pnpm flash-printer --preview`
// for this branch's preview. It creates a fresh printer enrollment key, saves it to the linked
// Vercel project, redeploys, registers the board, installs the firmware and waits until the board
// is online. The key is kept only in memory. Nothing secret is written to this computer.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import tls from "node:tls";

const preview = process.argv.includes("--preview");
const environment = preview ? "preview" : "production";
const keyName = "RECEIPTY_PRINTER_ENROLLMENT_KEY";
const boardBypassNote = "Receipty printers until launch";
const totalSteps = 6;
let currentStep = 0;

class Stop extends Error {}
/** Stops with what went wrong and what to do about it. */
function fail(cause, fix) {
  throw new Stop(cause + "\n  Fix: " + fix);
}
function stage(title, why) {
  currentStep++;
  console.log(`\n\x1b[1mStep ${currentStep} of ${totalSteps} · ${title}\x1b[0m`);
  if (why) console.log("  " + why);
}
const done = (text) => console.log("  \x1b[32m✓\x1b[0m " + text);
const note = (text) => console.log("  " + text);
const elapsed = (start) => {
  const seconds = Math.round((Date.now() - start) / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
};

function run(command, args, { input, env } = {}) {
  const result = spawnSync(command, args, { input, env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error?.code === "ENOENT") return null;
  if (result.error) throw result.error;
  return result;
}
function vercel(args, options) {
  const result = run("vercel", args, options);
  if (!result) fail("The Vercel CLI is not available.", "Run this as `pnpm flash-printer` from the repository, which uses the repo's Vercel CLI.");
  return result;
}
function lastLine(result) {
  return (result.stderr || result.stdout || "").trim().split("\n").at(-1);
}
function vercelApi(path, { method = "GET", body } = {}) {
  const args = ["api", path, "--raw"];
  if (method !== "GET") args.push("-X", method);
  if (body) args.push("--input", "-");
  const result = vercel(args, { input: body ? JSON.stringify(body) : undefined });
  if (result.status !== 0)
    fail(`Vercel refused ${method} ${path}: ${lastLine(result)}`, "Check `pnpm exec vercel whoami` and that your account can manage this project.");
  return JSON.parse(result.stdout);
}

/**
 * Calls the deployment through `vercel curl`, which signs in as you to pass Vercel's login while
 * the deployment is protected. The enrollment key goes to curl on stdin, never on a command line.
 */
function callDeployment(origin, path, { method = "GET", enrollmentKey, requestBody }) {
  const json = requestBody ? ["-H", "content-type: application/json", "--data", JSON.stringify(requestBody)] : [];
  const result = vercel(["curl", origin + path, "--", "-sS", "-X", method, "-H", "@-", ...json, "-w", "\n%{http_code}"], {
    input: "authorization: Bearer " + enrollmentKey + "\n",
  });
  if (result.status !== 0) fail(`Could not reach ${origin}: ${lastLine(result)}`, "Check your connection and `pnpm exec vercel whoami`.");
  const lines = result.stdout.trimEnd().split("\n");
  const status = Number(lines.pop());
  const text = lines.join("\n");
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status, body };
}

/** The root certificate the service's TLS chain leads to, from this computer's trusted roots. The board trusts exactly this one. */
function rootCertificate(host) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port: 443, servername: host }, () => {
      let certificate = socket.getPeerCertificate(true);
      while (certificate.issuerCertificate && certificate.issuerCertificate.fingerprint256 !== certificate.fingerprint256)
        certificate = certificate.issuerCertificate;
      socket.end();
      const top = new X509Certificate(certificate.raw);
      const trusted = tls.rootCertificates.map((pem) => new X509Certificate(pem));
      // A server may send a cross-signed copy of its root. Prefer the trusted self-signed copy of
      // the same root, which usually outlives the root that cross-signed it.
      const root = top.subject === top.issuer
        ? top
        : trusted.find((candidate) => candidate.subject === top.subject && candidate.publicKey.equals(top.publicKey)) ??
          trusted.find((candidate) => candidate.subject === top.issuer && top.checkIssued(candidate));
      if (!root) reject(new Stop(`No trusted root certificate found for ${host}.\n  Fix: Check the date and certificate store on this computer.`));
      else resolve(root);
    });
    socket.setTimeout(15000, () => socket.destroy(new Error("TLS connection timed out")));
    socket.on("error", reject);
  });
}

function runInstaller(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn("uv", ["run", "scripts/flash.py", ...args], { stdio: "inherit", env: { ...process.env, ...env } });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Stop("The installer stopped (exit " + code + ").\n  Fix: Read its message above. If it could not find the board, plug it in by USB-C and run this again."))));
  });
}

async function main() {
  console.log(`\x1b[1mReceipty · add a printer\x1b[0m (${environment})`);

  stage("Checking this computer");
  const whoami = vercel(["whoami"]);
  if (whoami.status !== 0) fail("You are not signed in to the Vercel CLI.", "Run `pnpm exec vercel login`.");
  const username = whoami.stdout.split("\n").map((line) => line.trim()).find((line) => line && !line.startsWith("<"));
  done("Signed in to Vercel as " + (username ?? "your account"));
  let link;
  try {
    link = JSON.parse(readFileSync(".vercel/project.json", "utf8"));
  } catch {
    fail("This folder is not linked to a Vercel project.", "Run `pnpm exec vercel link` and choose your Receipty project.");
  }
  const project = vercelApi(`/v9/projects/${link.projectId}`);
  done(`Linked to the Vercel project "${project.name}"`);
  if (!run("uv", ["--version"])) fail("uv is not installed. The firmware installer needs it.", "Install it from https://docs.astral.sh/uv/ and run this again.");
  const verified = run("uv", ["run", "scripts/flash.py", "--verify-only"]);
  if (verified.status !== 0) fail("The firmware bundle did not verify: " + lastLine(verified), "Check out an unmodified copy of the repository.");
  done("Firmware bundle verified");

  let origin, deployment;
  if (preview) {
    const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim();
    const { deployments } = vercelApi(`/v6/deployments?projectId=${link.projectId}&target=preview&limit=20`);
    const latest = deployments.find((candidate) => candidate.meta?.githubCommitRef === branch && candidate.state === "READY");
    if (!latest) fail(`No ready preview for the branch ${branch}.`, "Push the branch and wait for its preview to finish building.");
    deployment = vercelApi(`/v13/deployments/${latest.uid}`);
    const branchAlias = deployment.alias?.find((alias) => alias.includes("-git-"));
    if (!branchAlias) fail("This preview has no branch address.", "Deploy the preview from a Git branch.");
    origin = "https://" + branchAlias;
  } else {
    const { domains } = vercelApi(`/v9/projects/${link.projectId}/domains`);
    const serving = domains.filter((domain) => domain.verified && !domain.redirect && !domain.gitBranch).map((domain) => domain.name);
    const custom = serving.filter((name) => !name.endsWith(".vercel.app"));
    const host = (custom.length ? custom : serving).sort((a, b) => a.length - b.length)[0];
    if (!host) fail("This project has no production domain.", "Add a domain to the project in Vercel.");
    origin = "https://" + host;
    deployment = vercelApi(`/v13/deployments/${host}`);
  }
  done("The printer will connect to " + origin);
  const protection = project.ssoProtection?.deploymentType;
  const protectedTarget = preview ? Boolean(protection) : protection === "all";
  if (protectedTarget) note("This deployment is behind Vercel's login, so the board also gets a bypass that lets it through until launch.");

  stage("Creating a printer enrollment key", "This key lets this computer register printers. A new key replaces the old one. Printers that are already set up keep working: they sign in with their own key.");
  const enrollmentKey = randomBytes(32).toString("base64url");
  const saved = vercel(["env", "add", keyName, environment, "--sensitive", "--force", "--yes"], { input: enrollmentKey });
  if (saved.status !== 0) fail("Vercel did not save the key: " + lastLine(saved), "Check that your account can change this project's environment variables.");
  done(`Saved to Vercel as ${keyName} (${environment}, sensitive). This computer keeps it only in memory.`);

  stage("Redeploying so the key takes effect (about 2 minutes)", "Vercel applies a changed setting only to a new deployment. This rebuilds the same code with the new key.");
  const redeployStart = Date.now();
  const ticker = setInterval(() => note("… still deploying (" + elapsed(redeployStart) + ")"), 30000);
  const redeployed = await new Promise((resolve) => {
    const child = spawn("vercel", ["redeploy", deployment.url, "--environment", environment], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let output = "";
    child.stdout.on("data", (chunk) => ((stdout += chunk), (output += chunk)));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("exit", (code) => resolve({ code, stdout, output }));
  });
  clearInterval(ticker);
  if (redeployed.code !== 0) fail("The redeploy failed: " + redeployed.output.trim().split("\n").at(-1), "Open the deployment in Vercel to read its build log, then run this again.");
  // Registration talks to the new deployment itself. Right after a redeploy, a request to the domain can still
  // reach the previous deployment, which has the old key.
  const newDeployment = redeployed.stdout.match(/https:\/\/[a-z0-9.-]+\.vercel\.app/g)?.at(-1);
  if (!newDeployment) fail("The redeploy did not print the new deployment's address.", "Update the Vercel CLI with `pnpm install`, then run this again.");
  const keyCheckStart = Date.now();
  for (;;) {
    const { status } = callDeployment(newDeployment, "/api/printer-enrollments/" + randomUUID(), { enrollmentKey });
    if (status === 404) break;
    if (status === 503 && Date.now() - keyCheckStart > 120000)
      fail(`${origin} does not see ${keyName}.`, "Check the variable in the project's settings, then run this again.");
    if (status !== 401 && status !== 503 && status !== 404)
      fail(`${origin} answered ${status} when checking the key.`, preview ? "Make sure this branch's preview has finished building." : "Merge the change that adds printer enrollment, or try this branch with --preview.");
    if (Date.now() - keyCheckStart > 180000) fail(`${origin} still uses the old key after 3 minutes.`, "Check that the redeploy was promoted, then run this again.");
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  done(`${origin} is live with the new key (${elapsed(redeployStart)})`);

  let bypassSecret;
  if (protectedTarget) {
    const findBypass = (bypasses) => Object.entries(bypasses ?? {}).find(([, value]) => value.scope === "automation-bypass" && value.note === boardBypassNote)?.[0];
    bypassSecret = findBypass(project.protectionBypass);
    if (!bypassSecret) {
      const updated = vercelApi(`/v1/projects/${link.projectId}/protection-bypass`, { method: "PATCH", body: { generate: { note: boardBypassNote } } });
      bypassSecret = findBypass(updated.protectionBypass);
      if (!bypassSecret) fail("Vercel did not create the bypass for printers.", "Create a Protection Bypass for Automation named \"" + boardBypassNote + "\" in the project settings.");
    }
  }
  const rootCertificateDirectory = mkdtempSync(join(tmpdir(), "receipty-root-"));
  try {
    for (;;) {
      stage("Registering this board with " + new URL(origin).host, "Receipty gives the board a one-time grant. The board uses it once to register its own key, which never leaves the board.");
      // The chip ID lets the service retire this board's earlier registration once the board comes online.
      const chipRead = run("uv", ["run", "scripts/flash.py", "--print-chip-id"]);
      const chipId = chipRead?.stdout.match(/^Chip ID ((?:[0-9A-F]{2}:){5}[0-9A-F]{2})$/m)?.[1];
      if (!chipId) fail("Could not read the board: " + (chipRead ? lastLine(chipRead) : "uv is missing"), "Plug the board in by USB-C to its UART port, connect only one board, then run this again.");
      done(`Found the board ${chipId}`);
      const registered = callDeployment(newDeployment, "/api/printer-enrollments", { method: "POST", enrollmentKey, requestBody: { chipId } });
      if (registered.status !== 200 || !registered.body?.deviceId)
        fail(`Registration answered ${registered.status}: ${registered.body?.error ?? "no details"}`, "Run this again. If it keeps failing, check the deployment's function logs in Vercel.");
      const { deviceId, grant, grantExpiresAt } = registered.body;
      done(`Board ${deviceId.slice(0, 8)} registered. Its grant works once, until ${new Date(grantExpiresAt).toLocaleTimeString()}.`);

      stage("Installing the firmware", "The installer erases what the board saved before, then writes the firmware, the service address, the grant and the Wi-Fi setup slip.");
      const root = await rootCertificate(new URL(origin).host);
      const rootPath = join(rootCertificateDirectory, "root.pem");
      writeFileSync(rootPath, root.toString());
      note(`The board will trust ${root.subject.split("\n").find((line) => line.startsWith("CN="))?.slice(3) ?? "the service's root certificate"} for ${new URL(origin).host}.`);
      const installerArgs = [
        ...(protectedTarget ? ["--test-flash", origin] : ["--service-url", origin]),
        "--ca-pem", rootPath,
        "--expect-chip-id", chipId,
      ];
      await runInstaller(installerArgs, {
        RECEIPTY_PRINTER_ENROLLMENT: JSON.stringify({ deviceId, grant }),
        ...(bypassSecret ? { RECEIPTY_BENCH_BYPASS_SECRET: bypassSecret } : {}),
      });
      done("Firmware installed");

      stage("Getting the printer online", "The board registers once it reaches the internet through your Wi-Fi.");
      note("1. Plug the printer into the board's left (printer) port and power both on. It prints a Wi-Fi setup slip.");
      note("2. Scan the slip's QR code with your phone and join the network it names.");
      note("3. Enter your home Wi-Fi on the page that opens. The printer prints Connected to Wi-Fi.");
      const waitStart = Date.now();
      let lastReminder = waitStart;
      for (;;) {
        const { status, body } = callDeployment(newDeployment, "/api/printer-enrollments/" + deviceId, { enrollmentKey });
        if (status === 200 && body?.enrolled) break;
        if (status !== 200) fail(`Checking the board answered ${status}.`, "Run this again to register the board afresh.");
        if (Date.now() > new Date(grantExpiresAt).getTime())
          fail("The board did not register before its grant expired.", "Run this again to register it afresh.");
        if (Date.now() - lastReminder > 60000) {
          note(`… waiting for the board (${elapsed(waitStart)}). Is the printer on, and did it print the Wi-Fi slip?`);
          lastReminder = Date.now();
        }
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
      done(`Board ${deviceId.slice(0, 8)} is online and registered.`);
      note("The printer now prints Make this printer yours. Scan it and create a passkey to claim the printer.");
      note("To start over, or to give it away, hold BOOT for 30 seconds. It forgets your Wi-Fi and your household, and prints the Wi-Fi slip.");

      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      const again = (await prompt.question("\nAdd another printer with the same key? [y/N] ")).trim().toLowerCase();
      prompt.close();
      if (again !== "y" && again !== "yes") break;
      currentStep = 3;
    }
  } finally {
    rmSync(rootCertificateDirectory, { recursive: true, force: true });
  }
  console.log("\nDone. The enrollment key stays in Vercel until you run this again; nothing secret was saved on this computer.");
}

main().catch((error) => {
  console.error("\n\x1b[31m✗\x1b[0m " + (error instanceof Stop ? error.message : error.stack));
  process.exit(1);
});
