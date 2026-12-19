// Adds a printer to a Vercel Receipty deployment: `pnpm flash-printer` (production)
// or `pnpm flash-printer --preview` (this Git branch's preview).
//
// Uses your existing `vercel login` (OIDC token) to authorize with the deployment, generates a
// unique permanent ECDSA P-256 keypair per board, flashes the board over USB, and saves its
// public key directly in Postgres. No enrollment env var, no redeploy, no expiry, and no desk Wi-Fi.
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createInterface } from "node:readline/promises";
import {
  Stop,
  callDeployment,
  done,
  fail,
  lastLine,
  mintOperatorToken,
  note,
  resolveDeploymentTarget,
  run,
} from "./lib/vercel-operator.mjs";

const allowedFlags = new Set(["--preview"]);
const unknownFlags = process.argv.slice(2).filter((arg) => !allowedFlags.has(arg));
const preview = process.argv.includes("--preview");
const environment = preview ? "preview" : "production";
const directEnrollOperation = "direct-enroll";
let currentStep = 0;

function stage(title, why) {
  currentStep++;
  console.log(`\n\x1b[1mStep ${currentStep} · ${title}\x1b[0m`);
  if (why) console.log("  " + why);
}

function runInstaller(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn("uv", ["run", "scripts/flash.py", ...args], { stdio: "inherit", env: { ...process.env, ...env } });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Stop(
              "The installer stopped (exit " +
                code +
                ").\n  Fix: Read its message above. If it could not find the board, plug it in by USB-C and run this again.",
            ),
          ),
    );
  });
}

async function enrollBoardWithRetries(origin, payload, { bypassSecret, getTokens, refreshTokens }) {
  let tokens = await getTokens();
  let refreshedOn401 = false;
  let lastProblem = "no response";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await callDeployment(origin, "/api/printer-enrollments", {
      method: "POST",
      bearerToken: tokens.bearerToken,
      rawOidcToken: tokens.rawOidcToken,
      bypassSecret,
      requestBody: payload,
    });
    if (response.status === 200 && response.body?.enrolled === true && response.body?.deviceId === payload.deviceId) {
      return response.body;
    }
    if (response.status === 401 && !refreshedOn401) {
      refreshedOn401 = true;
      tokens = await refreshTokens();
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
  if (!run("uv", ["--version"]))
    fail(
      "uv is not installed. The firmware installer needs it.",
      "Install it from https://docs.astral.sh/uv/ and run this again.",
    );
  const verified = run("uv", ["run", "scripts/flash.py", "--verify-only"]);
  if (verified.status !== 0)
    fail("The firmware bundle did not verify: " + lastLine(verified), "Check out an unmodified copy of the repository.");
  done("Firmware bundle verified");

  const target = await resolveDeploymentTarget({ preview, createBypassIfMissing: true });
  done("Signed in to Vercel as " + target.username);
  done(`Linked to the Vercel project "${target.project.name}"`);
  done("The printer will connect to " + target.origin);
  if (target.protectedTarget) {
    note("This deployment has Vercel Deployment Protection enabled, so the board also receives a bypass secret.");
  }

  stage("Verifying Vercel project authorization");
  let tokens = await mintOperatorToken(target.origin, "/api/printer-enrollments");
  const authCheck = await callDeployment(target.origin, "/api/printer-enrollments", {
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
  });
  if (authCheck.status === 0) {
    fail(
      `Could not reach ${target.origin}: ${authCheck.networkError}`,
      "Check your internet connection and run this again.",
    );
  }
  if (authCheck.status === 404 || authCheck.status === 405) {
    fail(
      `${target.origin} answered HTTP ${authCheck.status} on /api/printer-enrollments.`,
      "Deploy the latest code before adding a printer.",
    );
  }
  if (authCheck.status !== 204) {
    fail(
      `${target.origin} refused authorization (HTTP ${authCheck.status}${authCheck.body?.error ? `: ${authCheck.body.error}` : ""}).`,
      "Deploy the latest code, confirm Vercel System Environment Variables and OIDC Federation are enabled, then run this again.",
    );
  }
  done("Deployment verified your Vercel project login");

  for (;;) {
    stage(
      "Flashing permanent identity onto the board",
      "Generates a unique P-256 keypair for this board and writes the firmware, service URL, key, and Wi-Fi setup receipt.",
    );
    const chipRead = run("uv", ["run", "scripts/flash.py", "--print-chip-id"]);
    const chipId = chipRead?.stdout.match(/^Chip ID ((?:[0-9A-F]{2}:){5}[0-9A-F]{2})$/m)?.[1];
    if (!chipId)
      fail(
        "Could not read the board: " + (chipRead ? lastLine(chipRead) : "uv is missing"),
        "Plug the board in by USB-C to its UART port, connect only one board, then run this again.",
      );
    done(`Found the board ${chipId}`);

    const deviceId = randomUUID();
    const { publicKey: publicKeyObject, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const signingKey = privateKey.export({ format: "der", type: "sec1" }).toString("base64url");
    const publicKey = publicKeyObject.export({ format: "der", type: "spki" }).toString("base64url");
    const proofMessage = ["receipty-v1", target.origin, directEnrollOperation, deviceId, chipId].join("\n");
    const signature = sign("sha256", Buffer.from(proofMessage), privateKey).toString("base64url");

    const installerArgs = [
      ...(target.protectedTarget ? ["--test-flash", target.origin] : ["--service-url", target.origin]),
      "--expect-chip-id",
      chipId,
    ];
    await runInstaller(installerArgs, {
      RECEIPTY_PRINTER_ENROLLMENT: JSON.stringify({ deviceId, signingKey }),
      ...(target.bypassSecret ? { RECEIPTY_BENCH_BYPASS_SECRET: target.bypassSecret } : {}),
    });
    done("Firmware and permanent key installed");

    stage("Saving the board's public key to " + target.host);
    await enrollBoardWithRetries(
      target.origin,
      { deviceId, chipId, publicKey, signature },
      {
        bypassSecret: target.bypassSecret,
        getTokens: async () => tokens,
        refreshTokens: async () => {
          tokens = await mintOperatorToken(target.origin, "/api/printer-enrollments", { skipCache: true });
          return tokens;
        },
      },
    );
    done(`Board ${deviceId} is permanently registered (no expiration).`);
    note("Ready to use now or box up for later: plug it into a printer, join home Wi-Fi, and it prints Make this printer yours.");
    note("To start over, or to give it away later, hold BOOT for 30 seconds.");

    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const again = (await prompt.question("\nAdd another printer? [y/N] ")).trim().toLowerCase();
    prompt.close();
    if (again !== "y" && again !== "yes") break;
    tokens = await mintOperatorToken(target.origin, "/api/printer-enrollments");
  }
  console.log("\nDone.");
}

main().catch((error) => {
  console.error("\n\x1b[31m✗\x1b[0m " + (error instanceof Stop ? error.message : error.stack));
  process.exit(1);
});
