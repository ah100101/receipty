// Adds a printer to a Receipty deployment: `pnpm flash-printer`, `pnpm flash-printer --preview`
// for this branch's preview, or `pnpm flash-printer --origin https://host` for a non-Vercel host.
//
// If RECEIPTY_PRINTER_ENROLLMENT_KEY is already set in this shell and accepted by the deployment,
// this skips key rotation and redeploying. Otherwise (or with --rotate-key), on Vercel it creates
// a fresh key, saves it as sensitive, and redeploys once before registering boards.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const preview = process.argv.includes("--preview");
const rotateKey = process.argv.includes("--rotate-key");
const environment = preview ? "preview" : "production";
const keyName = "RECEIPTY_PRINTER_ENROLLMENT_KEY";
const boardBypassNote = "Receipty printers";
let currentStep = 0;

class Stop extends Error {}
/** Stops with what went wrong and what to do about it. */
function fail(cause, fix) {
  throw new Stop(cause + "\n  Fix: " + fix);
}
function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) fail(`Provide a value after ${flag}.`, `Example: pnpm flash-printer ${flag} https://example.com`);
  return value;
}
function stage(title, why) {
  currentStep++;
  console.log(`\n\x1b[1mStep ${currentStep} · ${title}\x1b[0m`);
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
 * Calls a Vercel deployment through `vercel curl` (passing Deployment Protection) or calls a
 * self-hosted origin directly with `fetch`.
 */
async function callDeployment(origin, path, { method = "GET", enrollmentKey = "", requestBody, direct }) {
  if (direct) {
    const response = await fetch(origin + path, {
      method,
      redirect: "manual",
      headers: {
        ...(enrollmentKey ? { authorization: "Bearer " + enrollmentKey } : {}),
        ...(requestBody ? { "content-type": "application/json" } : {}),
      },
      body: requestBody ? JSON.stringify(requestBody) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: response.status, body };
  }
  const json = requestBody ? ["-H", "content-type: application/json", "--data", JSON.stringify(requestBody)] : [];
  const auth = enrollmentKey ? ["-H", "@-"] : [];
  const result = vercel(["curl", origin + path, "--", "-sS", "-X", method, ...auth, ...json, "-w", "\n%{http_code}"], {
    input: enrollmentKey ? "authorization: Bearer " + enrollmentKey + "\n" : undefined,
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

async function verifyCanonicalOrigin(origin, apiOrigin, direct) {
  const metadata = await callDeployment(apiOrigin, "/.well-known/oauth-protected-resource/mcp", { direct });
  if (metadata.status >= 300 && metadata.status < 400) {
    fail(
      `${origin} redirected (HTTP ${metadata.status}) instead of serving directly.`,
      "Printers refuse HTTP redirects. Verify the canonical non-redirecting domain in Vercel before flashing.",
    );
  }
  if (metadata.status !== 200) {
    fail(
      `${origin} answered HTTP ${metadata.status} when checking its canonical origin metadata.`,
      "Deploy the latest code and verify the deployment is healthy before flashing.",
    );
  }
  if (typeof metadata.body?.resource !== "string") {
    fail(
      `${origin} returned OAuth metadata without a canonical resource URL.`,
      "Verify the deployment is running Receipty and serving /.well-known/oauth-protected-resource/mcp.",
    );
  }
  let canonicalOrigin;
  try {
    canonicalOrigin = new URL(metadata.body.resource).origin;
  } catch {
    fail(
      `${origin} returned an invalid canonical resource URL: ${metadata.body.resource}.`,
      "Check RECEIPTY_SERVICE_ORIGIN and domain settings on the deployment.",
    );
  }
  if (canonicalOrigin !== origin) {
    fail(
      `${origin} reports canonical origin ${canonicalOrigin}.`,
      "Set RECEIPTY_SERVICE_ORIGIN (or configure domain redirects) and redeploy so the service's origin matches before flashing.",
    );
  }
}

function runInstaller(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn("uv", ["run", "scripts/flash.py", ...args], { stdio: "inherit", env: { ...process.env, ...env } });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Stop("The installer stopped (exit " + code + ").\n  Fix: Read its message above. If it could not find the board, plug it in by USB-C and run this again."))));
  });
}

async function main() {
  const customOrigin = argValue("--origin");
  const caPem = argValue("--ca-pem");
  if (customOrigin && preview) fail("Use either --origin or --preview, not both.", "Pass --origin https://your-host for self-hosted deployments.");
  console.log(`\x1b[1mReceipty · add a printer\x1b[0m (${customOrigin ? "custom host" : environment})`);

  stage("Checking this computer");
  if (!run("uv", ["--version"])) fail("uv is not installed. The firmware installer needs it.", "Install it from https://docs.astral.sh/uv/ and run this again.");
  const verified = run("uv", ["run", "scripts/flash.py", "--verify-only"]);
  if (verified.status !== 0) fail("The firmware bundle did not verify: " + lastLine(verified), "Check out an unmodified copy of the repository.");
  done("Firmware bundle verified");

  let origin;
  let apiOrigin;
  let enrollmentKey = process.env[keyName]?.trim() || "";
  let protectedTarget = false;
  let bypassSecret;

  if (customOrigin) {
    let parsed;
    try {
      parsed = new URL(customOrigin);
    } catch {
      fail("--origin must be a valid HTTPS URL.", "Example: pnpm flash-printer --origin https://receipty.example.com");
    }
    if (parsed.protocol !== "https:" || parsed.origin !== customOrigin)
      fail("--origin must be an HTTPS origin with no path.", "Example: pnpm flash-printer --origin https://receipty.example.com");
    if (caPem && !process.env.NODE_EXTRA_CA_CERTS)
      note(`Note: if ${customOrigin} uses a private CA, also export NODE_EXTRA_CA_CERTS=${caPem} so Node trusts it.`);
    if (!enrollmentKey)
      fail(`${keyName} is not set in this shell.`, `Export the same ${keyName} configured on ${customOrigin}, then run this again.`);
    origin = customOrigin;
    apiOrigin = customOrigin;
    await verifyCanonicalOrigin(origin, apiOrigin, true);
    done("The printer will connect to " + origin);

    stage("Checking printer enrollment key");
    const check = await callDeployment(apiOrigin, "/api/printer-enrollments", { enrollmentKey, direct: true });
    if (check.status !== 204)
      fail(`${origin} answered ${check.status} when checking ${keyName}.`, `Verify ${keyName} matches the deployment and that the deployment is up to date.`);
    done("Deployment accepted " + keyName);
  } else {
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

    let deployment;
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
    apiOrigin = origin;
    await verifyCanonicalOrigin(origin, apiOrigin, false);
    done("The printer will connect to " + origin);
    const protection = project.ssoProtection?.deploymentType;
    const ssoBlocksTarget = preview
      ? Boolean(protection)
      : protection === "all" || (protection === "all_except_custom_domains" && origin.endsWith(".vercel.app"));
    protectedTarget = ssoBlocksTarget || Boolean(project.passwordProtection);
    if (protectedTarget)
      note("This deployment has Vercel Deployment Protection enabled, so the board also receives a bypass secret.");

    let keyAccepted = false;
    if (enrollmentKey && !rotateKey) {
      stage("Checking existing printer enrollment key");
      const check = await callDeployment(apiOrigin, "/api/printer-enrollments", { enrollmentKey, direct: false });
      if (check.status === 204) {
        keyAccepted = true;
        done(`Deployment accepted ${keyName} from this shell — skipping redeploy`);
      } else if (check.status === 401 || check.status === 503) {
        note(`The key in this shell was not accepted (HTTP ${check.status}); rotating key and redeploying.`);
      } else {
        fail(`${origin} answered ${check.status} when checking the key.`, preview ? "Make sure this branch's preview has finished building." : "Deploy the latest code before adding a printer.");
      }
    }

    if (!keyAccepted) {
      stage("Creating a printer enrollment key", "This key lets this computer register printers. Printers that are already set up keep working: they sign in with their own key.");
      enrollmentKey = randomBytes(32).toString("base64url");
      const saved = vercel(["env", "add", keyName, environment, "--sensitive", "--force", "--yes"], { input: enrollmentKey });
      if (saved.status !== 0) fail("Vercel did not save the key: " + lastLine(saved), "Check that your account can change this project's environment variables.");
      done(`Saved to Vercel as ${keyName} (${environment}, sensitive).`);
      note(`Tip: to skip redeploying on future runs, store ${keyName} in your password manager and pass it via env.`);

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
      const newDeployment = redeployed.stdout.match(/https:\/\/[a-z0-9.-]+\.vercel\.app/g)?.at(-1);
      if (!newDeployment) fail("The redeploy did not print the new deployment's address.", "Update the Vercel CLI with `pnpm install`, then run this again.");
      apiOrigin = newDeployment;
      const keyCheckStart = Date.now();
      for (;;) {
        const { status } = await callDeployment(apiOrigin, "/api/printer-enrollments", { enrollmentKey, direct: false });
        if (status === 204) break;
        if (status === 503 && Date.now() - keyCheckStart > 120000)
          fail(`${origin} does not see ${keyName}.`, "Check the variable in the project's settings, then run this again.");
        if (status !== 401 && status !== 503)
          fail(`${origin} answered ${status} when checking the key.`, preview ? "Make sure this branch's preview has finished building." : "Deploy the latest code before adding a printer.");
        if (Date.now() - keyCheckStart > 180000) fail(`${origin} still uses the old key after 3 minutes.`, "Check that the redeploy was promoted, then run this again.");
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
      done(`${origin} is live with the new key (${elapsed(redeployStart)})`);
    }

    if (protectedTarget) {
      const findBypass = (bypasses) => Object.entries(bypasses ?? {}).find(([, value]) => value.scope === "automation-bypass" && value.note === boardBypassNote)?.[0];
      bypassSecret = findBypass(project.protectionBypass);
      if (!bypassSecret) {
        const updated = vercelApi(`/v1/projects/${link.projectId}/protection-bypass`, { method: "PATCH", body: { generate: { note: boardBypassNote } } });
        bypassSecret = findBypass(updated.protectionBypass);
        if (!bypassSecret) fail("Vercel did not create the bypass for printers.", "Create a Protection Bypass for Automation named \"" + boardBypassNote + "\" in the project settings.");
      }
    }
  }

  for (;;) {
    stage("Registering this board with " + new URL(origin).host, "Receipty gives the board a one-time grant. The board uses it once to register its own key, which never leaves the board.");
    const chipRead = run("uv", ["run", "scripts/flash.py", "--print-chip-id"]);
    const chipId = chipRead?.stdout.match(/^Chip ID ((?:[0-9A-F]{2}:){5}[0-9A-F]{2})$/m)?.[1];
    if (!chipId) fail("Could not read the board: " + (chipRead ? lastLine(chipRead) : "uv is missing"), "Plug the board in by USB-C to its UART port, connect only one board, then run this again.");
    done(`Found the board ${chipId}`);
    const registered = await callDeployment(apiOrigin, "/api/printer-enrollments", {
      method: "POST",
      enrollmentKey,
      requestBody: { chipId },
      direct: Boolean(customOrigin),
    });
    if (registered.status !== 200 || !registered.body?.deviceId)
      fail(`Registration answered ${registered.status}: ${registered.body?.error ?? "no details"}`, "Run this again. If it keeps failing, check the deployment's logs.");
    const { deviceId, grant, grantExpiresAt } = registered.body;
    done(`Board ${deviceId.slice(0, 8)} registered. Its grant works once, until ${new Date(grantExpiresAt).toLocaleTimeString()}.`);

    stage("Installing the firmware", "The installer erases what the board saved before, then writes the firmware, the service address, the grant and the Wi-Fi setup receipt.");
    const installerArgs = [
      ...(protectedTarget ? ["--test-flash", origin] : ["--service-url", origin]),
      ...(caPem ? ["--ca-pem", caPem] : []),
      "--expect-chip-id", chipId,
    ];
    await runInstaller(installerArgs, {
      RECEIPTY_PRINTER_ENROLLMENT: JSON.stringify({ deviceId, grant }),
      ...(bypassSecret ? { RECEIPTY_BENCH_BYPASS_SECRET: bypassSecret } : {}),
    });
    done("Firmware installed");

    stage("Getting the printer online", "The board registers once it reaches the internet through your Wi-Fi.");
    note("1. Plug the printer into the board's left (printer) port and power both on. It prints a Wi-Fi setup receipt.");
    note("2. Scan the receipt's QR code with your phone and join the network it names.");
    note("3. Enter your home Wi-Fi on the page that opens. The printer prints Connected to Wi-Fi.");
    const waitStart = Date.now();
    let lastReminder = waitStart;
    for (;;) {
      const { status, body } = await callDeployment(apiOrigin, "/api/printer-enrollments/" + deviceId, {
        enrollmentKey,
        direct: Boolean(customOrigin),
      });
      if (status === 200 && body?.enrolled) break;
      if (status !== 200) fail(`Checking the board answered ${status}.`, "Run this again to register the board afresh.");
      if (Date.now() > new Date(grantExpiresAt).getTime())
        fail("The board did not register before its grant expired.", "Run this again to register it afresh.");
      if (Date.now() - lastReminder > 60000) {
        note(`… waiting for the board (${elapsed(waitStart)}). Is the printer on, and did it print the Wi-Fi receipt?`);
        lastReminder = Date.now();
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    done(`Board ${deviceId.slice(0, 8)} is online and registered.`);
    note("The printer now prints Make this printer yours. Scan it and create a passkey to claim the printer.");
    note("To start over, or to give it away, hold BOOT for 30 seconds. It forgets your Wi-Fi and your household, and prints the Wi-Fi receipt.");

    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const again = (await prompt.question("\nAdd another printer with the same key? [y/N] ")).trim().toLowerCase();
    prompt.close();
    if (again !== "y" && again !== "yes") break;
  }
  console.log("\nDone.");
}

main().catch((error) => {
  console.error("\n\x1b[31m✗\x1b[0m " + (error instanceof Stop ? error.message : error.stack));
  process.exit(1);
});
