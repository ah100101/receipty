// Adds a printer to a Vercel Receipty deployment: `pnpm flash-printer` (production)
// or `pnpm flash-printer --preview` (this Git branch's preview).
//
// Uses your existing `vercel login` (OIDC token) to authorize with the deployment, generates a
// unique permanent ECDSA P-256 keypair per board, flashes the board over USB, and saves its
// public key directly in Postgres. No enrollment env var, no redeploy, no expiry, and no desk Wi-Fi.
import { Buffer } from "node:buffer";
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { exchangeVercelOidcToken } from "@vercel/oidc";

const allowedFlags = new Set(["--preview"]);
const unknownFlags = process.argv.slice(2).filter((arg) => !allowedFlags.has(arg));
const preview = process.argv.includes("--preview");
const environment = preview ? "preview" : "production";
const boardBypassNote = "Receipty printers";
const directEnrollOperation = "direct-enroll";
let currentStep = 0;

class Stop extends Error {}
/** Stops with what went wrong and what to do about it. */
function fail(cause, fix) {
  throw new Stop(cause + "\n  Fix: " + fix);
}
function stage(title, why) {
  currentStep++;
  console.log(`\n\x1b[1mStep ${currentStep} · ${title}\x1b[0m`);
  if (why) console.log("  " + why);
}
const done = (text) => console.log("  \x1b[32m✓\x1b[0m " + text);
const note = (text) => console.log("  " + text);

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
function vercelApi(path, { method = "GET", body, scope } = {}) {
  const args = ["api", path, "--raw"];
  if (scope) args.push("--scope", scope);
  if (method !== "GET") args.push("-X", method);
  if (body) args.push("--input", "-");
  const result = vercel(args, { input: body ? JSON.stringify(body) : undefined });
  if (result.status !== 0)
    fail(`Vercel refused ${method} ${path}: ${lastLine(result)}`, "Check `pnpm exec vercel whoami` and that your account can manage this project.");
  return JSON.parse(result.stdout);
}

function isProtectedTarget(project, origin) {
  const protection = project.ssoProtection?.deploymentType;
  const ssoBlocksTarget = preview
    ? Boolean(protection)
    : protection === "all" || (protection === "all_except_custom_domains" && origin.endsWith(".vercel.app"));
  return ssoBlocksTarget || Boolean(project.passwordProtection);
}

function ensureBoardBypassSecret(project, projectId, scope) {
  const findBypass = (bypasses) =>
    Object.entries(bypasses ?? {}).find(([, value]) => value.scope === "automation-bypass" && value.note === boardBypassNote)?.[0];
  let bypassSecret = findBypass(project.protectionBypass);
  if (!bypassSecret) {
    const updated = vercelApi(`/v1/projects/${projectId}/protection-bypass`, {
      method: "PATCH",
      scope,
      body: { generate: { note: boardBypassNote } },
    });
    bypassSecret = findBypass(updated.protectionBypass);
    if (!bypassSecret) {
      fail(
        "Vercel did not create the bypass for printers.",
        `Create a Protection Bypass for Automation named "${boardBypassNote}" in the project settings.`,
      );
    }
  }
  return bypassSecret;
}

async function callDeployment(origin, path, { method = "GET", bearerToken = "", bypassSecret = "", requestBody } = {}) {
  let response;
  try {
    response = await fetch(origin + path, {
      method,
      redirect: "manual",
      headers: {
        ...(bearerToken ? { authorization: "Bearer " + bearerToken } : {}),
        ...(bypassSecret ? { "x-vercel-protection-bypass": bypassSecret } : {}),
        ...(requestBody ? { "content-type": "application/json" } : {}),
      },
      body: requestBody ? JSON.stringify(requestBody) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    return { status: 0, body: null, networkError: error instanceof Error ? error.message : String(error) };
  }
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body, networkError: null };
}

async function fetchCanonicalOrigin(origin, bypassSecret) {
  const metadata = await callDeployment(origin, "/.well-known/oauth-protected-resource/mcp", { bypassSecret });
  if (metadata.status === 0) {
    fail(`Could not reach ${origin}: ${metadata.networkError}`, "Check your internet connection and verify the deployment is live.");
  }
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
  try {
    return new URL(metadata.body.resource).origin;
  } catch {
    fail(
      `${origin} returned an invalid canonical resource URL: ${metadata.body.resource}.`,
      "Check RECEIPTY_SERVICE_ORIGIN and domain settings on the deployment.",
    );
  }
}

async function mintEnrollmentToken(origin, { skipCache = false } = {}) {
  const result = vercel(["project", "token", "--format=json"]);
  if (result.status !== 0) {
    fail(
      `Could not obtain a Vercel OIDC token: ${lastLine(result)}`,
      "Run `pnpm exec vercel login` and confirm Secure Backend Access with OIDC Federation is enabled on this Vercel project.",
    );
  }
  let rawToken = null;
  try {
    rawToken = JSON.parse(result.stdout)?.token ?? null;
  } catch {
    rawToken = null;
  }
  if (typeof rawToken !== "string" || !rawToken) {
    fail("The Vercel CLI returned an invalid OIDC token response.", "Update the Vercel CLI with `pnpm install`, then run this again.");
  }
  try {
    return await exchangeVercelOidcToken({
      token: rawToken,
      audience: `${origin}/api/printer-enrollments`,
      skipCache,
    });
  } catch (error) {
    fail(
      `Could not exchange the Vercel OIDC token for ${origin}: ${error instanceof Error ? error.message : String(error)}`,
      "Check your connection and confirm OIDC Federation is enabled on this Vercel project.",
    );
  }
}

function runInstaller(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn("uv", ["run", "scripts/flash.py", ...args], { stdio: "inherit", env: { ...process.env, ...env } });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Stop("The installer stopped (exit " + code + ").\n  Fix: Read its message above. If it could not find the board, plug it in by USB-C and run this again.")),
    );
  });
}

async function enrollBoardWithRetries(origin, payload, { bypassSecret, getToken, refreshToken }) {
  let token = await getToken();
  let refreshedOn401 = false;
  let lastProblem = "no response";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await callDeployment(origin, "/api/printer-enrollments", {
      method: "POST",
      bearerToken: token,
      bypassSecret,
      requestBody: payload,
    });
    if (response.status === 200 && response.body?.enrolled === true && response.body?.deviceId === payload.deviceId) {
      return response.body;
    }
    if (response.status === 401 && !refreshedOn401) {
      refreshedOn401 = true;
      token = await refreshToken();
      attempt--;
      continue;
    }
    lastProblem = response.networkError
      ? response.networkError
      : `HTTP ${response.status}${response.body?.error ? `: ${response.body.error}` : ""}`;
    const retryable = response.status === 0 || response.status >= 500;
    if (!retryable || attempt === 3) break;
    note(`Enrollment request failed (${lastProblem}); retrying (${attempt}/3)…`);
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
  fail(
    `The board was flashed, but saving its key to ${origin} failed (${lastProblem}).`,
    "Keep this board plugged into USB (do not move it to a printer yet) and run `pnpm flash-printer` again.",
  );
}

async function main() {
  if (unknownFlags.length) {
    fail(
      `Unsupported argument: ${unknownFlags.join(" ")}`,
      "Use `pnpm flash-printer` for production or `pnpm flash-printer --preview` for this branch's Vercel preview.",
    );
  }
  console.log(`\x1b[1mReceipty · add a printer\x1b[0m (${environment})`);

  stage("Checking this computer and Vercel project");
  if (!run("uv", ["--version"])) fail("uv is not installed. The firmware installer needs it.", "Install it from https://docs.astral.sh/uv/ and run this again.");
  const verified = run("uv", ["run", "scripts/flash.py", "--verify-only"]);
  if (verified.status !== 0) fail("The firmware bundle did not verify: " + lastLine(verified), "Check out an unmodified copy of the repository.");
  done("Firmware bundle verified");

  const whoami = vercel(["whoami"]);
  if (whoami.status !== 0) fail("You are not signed in to the Vercel CLI.", "Run `pnpm exec vercel login`.");
  const username = whoami.stdout
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("<"));
  done("Signed in to Vercel as " + (username ?? "your account"));

  let link;
  try {
    link = JSON.parse(readFileSync(".vercel/project.json", "utf8"));
  } catch {
    fail("This folder is not linked to a Vercel project.", "Run `pnpm exec vercel link` and choose your Receipty project.");
  }
  const scope = typeof link.orgId === "string" && link.orgId.startsWith("team_") ? link.orgId : undefined;
  const project = vercelApi(`/v9/projects/${link.projectId}`, { scope });
  done(`Linked to the Vercel project "${project.name}"`);

  let origin;
  let servingHosts = [];
  if (preview) {
    const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim();
    const { deployments } = vercelApi(`/v6/deployments?projectId=${link.projectId}&target=preview&limit=20`, { scope });
    const latest = deployments.find((candidate) => candidate.meta?.githubCommitRef === branch && candidate.state === "READY");
    if (!latest) fail(`No ready preview for the branch ${branch}.`, "Push the branch and wait for its preview to finish building.");
    const deployment = vercelApi(`/v13/deployments/${latest.uid}`, { scope });
    const branchAlias = deployment.alias?.find((alias) => alias.includes("-git-"));
    if (!branchAlias) fail("This preview has no branch address.", "Deploy the preview from a Git branch.");
    origin = "https://" + branchAlias;
  } else {
    const { domains } = vercelApi(`/v9/projects/${link.projectId}/domains`, { scope });
    servingHosts = domains.filter((domain) => domain.verified && !domain.redirect && !domain.gitBranch).map((domain) => domain.name);
    const custom = servingHosts.filter((name) => !name.endsWith(".vercel.app"));
    const host = (custom.length ? custom : servingHosts).sort((a, b) => a.length - b.length)[0];
    if (!host) fail("This project has no production domain.", "Add a domain to the project in Vercel.");
    origin = "https://" + host;
  }

  let protectedTarget = isProtectedTarget(project, origin);
  let bypassSecret = protectedTarget ? ensureBoardBypassSecret(project, link.projectId, scope) : "";

  let canonicalOrigin = await fetchCanonicalOrigin(origin, bypassSecret);
  if (canonicalOrigin !== origin) {
    const canonicalHost = new URL(canonicalOrigin).host;
    if (!preview && servingHosts.includes(canonicalHost)) {
      origin = canonicalOrigin;
      protectedTarget = isProtectedTarget(project, origin);
      bypassSecret = protectedTarget ? ensureBoardBypassSecret(project, link.projectId, scope) : "";
      canonicalOrigin = await fetchCanonicalOrigin(origin, bypassSecret);
    }
    if (canonicalOrigin !== origin) {
      fail(
        `${origin} reports canonical origin ${canonicalOrigin}.`,
        "Set RECEIPTY_SERVICE_ORIGIN (or configure domain redirects) and redeploy so the service's origin matches before flashing.",
      );
    }
  }
  done("The printer will connect to " + origin);
  if (protectedTarget) {
    note("This deployment has Vercel Deployment Protection enabled, so the board also receives a bypass secret.");
  }

  stage("Verifying Vercel project authorization");
  let enrollmentToken = await mintEnrollmentToken(origin);
  const authCheck = await callDeployment(origin, "/api/printer-enrollments", { bearerToken: enrollmentToken, bypassSecret });
  if (authCheck.status === 0) {
    fail(`Could not reach ${origin}: ${authCheck.networkError}`, "Check your internet connection and run this again.");
  }
  if (authCheck.status === 404 || authCheck.status === 405) {
    fail(`${origin} answered HTTP ${authCheck.status} on /api/printer-enrollments.`, "Deploy the latest code before adding a printer.");
  }
  if (authCheck.status !== 204) {
    fail(
      `${origin} refused authorization (HTTP ${authCheck.status}${authCheck.body?.error ? `: ${authCheck.body.error}` : ""}).`,
      "Deploy the latest code, confirm Vercel System Environment Variables and OIDC Federation are enabled, then run this again.",
    );
  }
  done("Deployment verified your Vercel project login");

  for (;;) {
    stage("Flashing permanent identity onto the board", "Generates a unique P-256 keypair for this board and writes the firmware, service URL, key, and Wi-Fi setup receipt.");
    const chipRead = run("uv", ["run", "scripts/flash.py", "--print-chip-id"]);
    const chipId = chipRead?.stdout.match(/^Chip ID ((?:[0-9A-F]{2}:){5}[0-9A-F]{2})$/m)?.[1];
    if (!chipId) fail("Could not read the board: " + (chipRead ? lastLine(chipRead) : "uv is missing"), "Plug the board in by USB-C to its UART port, connect only one board, then run this again.");
    done(`Found the board ${chipId}`);

    const deviceId = randomUUID();
    const { publicKey: publicKeyObject, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const signingKey = privateKey.export({ format: "der", type: "sec1" }).toString("base64url");
    const publicKey = publicKeyObject.export({ format: "der", type: "spki" }).toString("base64url");
    const proofMessage = ["receipty-v1", origin, directEnrollOperation, deviceId, chipId].join("\n");
    const signature = sign("sha256", Buffer.from(proofMessage), privateKey).toString("base64url");

    const installerArgs = [
      ...(protectedTarget ? ["--test-flash", origin] : ["--service-url", origin]),
      "--expect-chip-id",
      chipId,
    ];
    await runInstaller(installerArgs, {
      RECEIPTY_PRINTER_ENROLLMENT: JSON.stringify({ deviceId, signingKey }),
      ...(bypassSecret ? { RECEIPTY_BENCH_BYPASS_SECRET: bypassSecret } : {}),
    });
    done("Firmware and permanent key installed");

    stage("Saving the board's public key to " + new URL(origin).host);
    await enrollBoardWithRetries(
      origin,
      { deviceId, chipId, publicKey, signature },
      {
        bypassSecret,
        getToken: async () => enrollmentToken,
        refreshToken: async () => {
          enrollmentToken = await mintEnrollmentToken(origin, { skipCache: true });
          return enrollmentToken;
        },
      },
    );
    done(`Board ${deviceId.slice(0, 8)} is permanently registered (no expiration).`);
    note("Ready to use now or box up for later: plug it into a printer, join home Wi-Fi, and it prints Make this printer yours.");
    note("To start over, or to give it away later, hold BOOT for 30 seconds.");

    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const again = (await prompt.question("\nAdd another printer? [y/N] ")).trim().toLowerCase();
    prompt.close();
    if (again !== "y" && again !== "yes") break;
    enrollmentToken = await mintEnrollmentToken(origin);
  }
  console.log("\nDone.");
}

main().catch((error) => {
  console.error("\n\x1b[31m✗\x1b[0m " + (error instanceof Stop ? error.message : error.stack));
  process.exit(1);
});
