// Operator firmware release, signing, USB upgrade, and OTA rollout CLI:
//   pnpm firmware init-key [--out ~/.config/receipty/firmware-signing-key.pem] [--force]
//   pnpm firmware release <version> --build <n> [--key <path>]
//   pnpm firmware upgrade-usb [--bundle firmware/releases/<version>] [--port <port>] [--expect-chip-id <mac>]
//   pnpm firmware publish <version> [--preview]
//   pnpm firmware canary <deviceId-or-prefix> <version|clear> [--preview]
//   pnpm firmware rollout <version> [--preview] [--force]
//   pnpm firmware pause [--preview]
//   pnpm firmware status [--preview]
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  Stop,
  callDeployment,
  done,
  fail,
  mintOperatorToken,
  note,
  resolveDeploymentTarget,
  resolveDevicePrefix,
} from "./lib/vercel-operator.mjs";

const defaultKeyPath = join(homedir(), ".config", "receipty", "firmware-signing-key.pem");
const sharedOtaPath = resolve("packages/shared/src/firmware-ota.ts");
const cppKeysHeaderPath = resolve("firmware/src/release_signing_keys.h");
const versionPattern = /^v\d+\.\d+(?:\.\d+)?(?:-[a-z0-9]+)?$/;

function parseArgs(argv) {
  const flags = new Map();
  const booleans = new Set();
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--preview" || arg === "--force") {
      booleans.add(arg);
    } else if (arg === "--build" || arg === "--key" || arg === "--out" || arg === "--bundle" || arg === "--port" || arg === "--expect-chip-id") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) fail(`Missing value for ${arg}.`, "Check the command usage.");
      flags.set(arg, value);
    } else if (arg.startsWith("--")) {
      fail(`Unsupported flag: ${arg}`, "Run `pnpm firmware` with no arguments to see usage.");
    } else {
      positional.push(arg);
    }
  }
  return { command: positional[0], args: positional.slice(1), flags, booleans };
}

function runInherited(command, args) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, { stdio: "inherit", env: process.env });
    child.on("error", rejectPromise);
    child.on("exit", (code) =>
      code === 0 ? resolvePromise() : rejectPromise(new Stop(`${command} exited with status ${code}.\n  Fix: Read the output above.`)),
    );
  });
}

function signingMessage({ version, build, bytes, sha256 }) {
  return ["receipty-ota-v1", "receipty-s3-8mb", version, String(build), String(bytes), sha256].join("\n");
}

function updatePinnedKeysInRepo(publicKeyPem) {
  const trimmedPem = publicKeyPem.trim();
  const sharedSource = readFileSync(sharedOtaPath, "utf8");
  const tsBlock = `export const firmwareSigningPublicKeys: readonly string[] = [\n  ${JSON.stringify(trimmedPem)},\n];`;
  const nextShared = sharedSource.replace(
    /export const firmwareSigningPublicKeys: readonly string\[] = \[[\s\S]*?\];/,
    tsBlock,
  );
  if (nextShared === sharedSource && !sharedSource.includes(JSON.stringify(trimmedPem))) {
    fail(
      `Could not update firmwareSigningPublicKeys in ${sharedOtaPath}.`,
      "Ensure packages/shared/src/firmware-ota.ts has not been structurally altered.",
    );
  }
  writeFileSync(sharedOtaPath, nextShared);

  const cppSource = readFileSync(cppKeysHeaderPath, "utf8");
  const escapedPemLines = trimmedPem
    .split("\n")
    .map((line) => `    "${line}\\n"`)
    .join("\n");
  const cppBlock =
    `static constexpr const char *const kReleaseSigningKeysPem[] = {\n${escapedPemLines},\n};\n` +
    `static constexpr size_t kReleaseSigningKeyCount = 1;`;
  const nextCpp = cppSource.replace(
    /static constexpr const char \*const kReleaseSigningKeysPem\[\] = \{[\s\S]*?\};\nstatic constexpr size_t kReleaseSigningKeyCount = \d+;/,
    cppBlock,
  );
  if (nextCpp === cppSource && !cppSource.includes(trimmedPem.split("\n")[1])) {
    fail(
      `Could not update kReleaseSigningKeysPem in ${cppKeysHeaderPath}.`,
      "Ensure firmware/src/release_signing_keys.h has not been structurally altered.",
    );
  }
  writeFileSync(cppKeysHeaderPath, nextCpp);
}

async function confirmPrompt(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await prompt.question(question)).trim().toLowerCase();
  prompt.close();
  return answer === "y" || answer === "yes";
}

function printUsage() {
  console.log(`\x1b[1mReceipty · firmware\x1b[0m

Usage:
  pnpm firmware init-key [--out <path>] [--force]
  pnpm firmware release <version> --build <n> [--key <path>]
  pnpm firmware upgrade-usb [--bundle <dir>] [--port <port>] [--expect-chip-id <mac>]
  pnpm firmware publish <version> [--preview]
  pnpm firmware canary <deviceId-or-prefix> <version|clear> [--preview]
  pnpm firmware rollout <version> [--preview] [--force]
  pnpm firmware pause [--preview]
  pnpm firmware status [--preview]`);
}

async function handleInitKey(flags, booleans) {
  const keyPath = resolve(flags.get("--out") ?? defaultKeyPath);
  if (keyPath.startsWith(resolve("."))) {
    fail(
      `Refusing to store the private firmware signing key inside the repository (${keyPath}).`,
      `Use the default path outside the repo (${defaultKeyPath}) or pass --out /path/outside/repo.pem.`,
    );
  }
  if (existsSync(keyPath) && !booleans.has("--force")) {
    fail(
      `Signing key already exists at ${keyPath}.`,
      "Keep using it (do not overwrite an active signing key unless rotating), or pass --force.",
    );
  }
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privatePem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const publicPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
  writeFileSync(keyPath, privatePem, { mode: 0o600 });
  chmodSync(keyPath, 0o600);
  updatePinnedKeysInRepo(publicPem);

  done(`Saved offline ECDSA P-256 private signing key to ${keyPath} (0600)`);
  done("Pinned matching public key in packages/shared/src/firmware-ota.ts and firmware/src/release_signing_keys.h");
  note("Back up the private key in your password manager (1Password / iCloud Keychain); never commit it.");
  note("Next: commit the two public-key files, deploy to Vercel, then run `pnpm firmware release v0.6 --build 6`.");
}

async function handleRelease(args, flags) {
  const version = args[0];
  const rawBuild = flags.get("--build");
  const build = rawBuild && /^\d+$/.test(rawBuild) ? Number(rawBuild) : NaN;
  if (!version || !versionPattern.test(version)) {
    fail("Invalid or missing version.", "Run `pnpm firmware release v0.6 --build 6`.");
  }
  if (!Number.isSafeInteger(build) || build <= 0) {
    fail("Invalid or missing --build number.", "Pass a strictly increasing positive integer, e.g. `--build 6`.");
  }
  const keyPath = resolve(flags.get("--key") ?? process.env.RECEIPTY_FIRMWARE_SIGNING_KEY_FILE ?? defaultKeyPath);
  if (!existsSync(keyPath)) {
    fail(
      `Firmware signing key not found at ${keyPath}.`,
      "Run `pnpm firmware init-key` first (or pass `--key /path/to/key.pem`).",
    );
  }
  const privateKey = createPrivateKey(readFileSync(keyPath, "utf8"));
  const publicPem = createPublicKey(privateKey).export({ format: "pem", type: "spki" }).toString().trim();
  const cppHeader = readFileSync(cppKeysHeaderPath, "utf8");
  if (!cppHeader.includes(publicPem.split("\n")[1])) {
    fail(
      "The private key does not match any public key pinned in firmware/src/release_signing_keys.h.",
      "Use the matching key or run `pnpm firmware init-key` before building a new release.",
    );
  }

  const outputDir = resolve("firmware/releases", version);
  await runInherited("uv", [
    "run",
    "scripts/build_firmware.py",
    "--output",
    outputDir,
    "--version",
    version,
    "--build",
    String(build),
  ]);

  const manifestPath = join(outputDir, "manifest.json");
  const binaryPath = join(outputDir, "firmware.bin");
  const binary = readFileSync(binaryPath);
  const sha256 = createHash("sha256").update(binary).digest("hex");
  const message = signingMessage({ version, build, bytes: binary.length, sha256 });
  const signature = sign("sha256", Buffer.from(message), privateKey).toString("base64url");

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.signature = signature;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

  done(`Built and signed ${version} (build ${build}, ${binary.length} bytes) at firmware/releases/${version}`);
  note(`SHA-256: ${sha256}`);
}

async function handleUpgradeUsb(flags) {
  const bundle = flags.get("--bundle");
  if (!bundle) {
    fail(
      "Specify which firmware release directory to flash.",
      "Run `pnpm firmware upgrade-usb --bundle firmware/releases/v0.6`.",
    );
  }
  const flashArgs = ["run", "scripts/flash.py", "--upgrade-app-only", "--bundle", bundle];
  if (flags.get("--port")) flashArgs.push("--port", flags.get("--port"));
  if (flags.get("--expect-chip-id")) flashArgs.push("--expect-chip-id", flags.get("--expect-chip-id"));
  await runInherited("uv", flashArgs);
}

async function handlePublish(args, preview) {
  const version = args[0];
  if (!version || !versionPattern.test(version)) {
    fail("Invalid or missing version.", "Run `pnpm firmware publish v0.6 [--preview]`.");
  }
  const bundleDir = resolve("firmware/releases", version);
  const manifestPath = join(bundleDir, "manifest.json");
  const binaryPath = join(bundleDir, "firmware.bin");
  if (!existsSync(manifestPath) || !existsSync(binaryPath)) {
    fail(`Release bundle not found at firmware/releases/${version}.`, `Run \`pnpm firmware release ${version} --build <n>\` first.`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!manifest.signature || !manifest.build || manifest.version !== version) {
    fail(`Release manifest at firmware/releases/${version}/manifest.json is unsigned or incomplete.`, `Rebuild it with \`pnpm firmware release ${version} --build <n>\`.`);
  }
  const binary = readFileSync(binaryPath);
  const sha256 = createHash("sha256").update(binary).digest("hex");
  if (sha256 !== manifest.sha256?.["firmware.bin"]) {
    fail(`firmware.bin checksum does not match manifest.json for ${version}.`, "Rebuild the release bundle cleanly.");
  }

  const target = await resolveDeploymentTarget({ preview, createBypassIfMissing: false });
  const tokens = await mintOperatorToken(target.origin, "/api/operator");
  console.log(`\x1b[1mReceipty · firmware publish\x1b[0m (${target.environment} · ${target.host})`);
  note(`Uploading ${version} (build ${manifest.build}, ${binary.length} bytes) to ${target.host}…`);

  const response = await callDeployment(target.origin, "/api/operator/firmware", {
    method: "POST",
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
    rawBody: binary,
    headers: {
      "content-type": "application/octet-stream",
      "x-receipty-firmware-version": version,
      "x-receipty-firmware-build": String(manifest.build),
      "x-receipty-firmware-sha256": sha256,
      "x-receipty-firmware-signature": manifest.signature,
    },
    timeoutMs: 120_000,
  });
  if (response.status !== 200 || !response.body?.release) {
    fail(
      `Failed to publish ${version} to ${target.host} (HTTP ${response.status}${response.body?.error ? `: ${response.body.error}` : ""}).`,
      "Confirm the deployment is up to date and has the matching public signing key pinned.",
    );
  }
  done(
    response.body.alreadyPublished
      ? `${version} (build ${manifest.build}) was already published on ${target.host}.`
      : `Published ${version} (build ${manifest.build}) to ${target.host} (not rolled out yet).`,
  );
}

async function handleCanary(args, preview) {
  const [deviceQuery, versionArg] = args;
  if (!deviceQuery || !versionArg || args.length > 2) {
    fail("Usage: `pnpm firmware canary <deviceId-or-prefix> <version|clear> [--preview]`.", "Check arguments and try again.");
  }
  const version = versionArg === "clear" ? null : versionArg;
  if (version !== null && !versionPattern.test(version)) {
    fail(`Invalid version "${versionArg}".`, "Pass a version like `v0.7` or `clear`.");
  }

  const target = await resolveDeploymentTarget({ preview, createBypassIfMissing: false });
  const tokens = await mintOperatorToken(target.origin, "/api/operator");
  console.log(`\x1b[1mReceipty · firmware canary\x1b[0m (${target.environment} · ${target.host})`);

  const listResponse = await callDeployment(target.origin, "/api/operator/printers?all=1", {
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
  });
  if (listResponse.status !== 200 || !Array.isArray(listResponse.body?.printers)) {
    fail(`Could not load board list from ${target.host} (HTTP ${listResponse.status}).`, "Verify deployment health.");
  }
  const match = resolveDevicePrefix(listResponse.body.printers, deviceQuery);
  if (match.outcome !== "matched") {
    fail(
      match.outcome === "ambiguous"
        ? `Prefix "${deviceQuery}" matched ${match.matches.length} boards.`
        : `Board "${deviceQuery}" not found or invalid prefix (need at least 8 hex chars).`,
      "Run `pnpm printers` to see exact board UUIDs.",
    );
  }
  const board = match.board;
  console.log("");
  console.log(`  Environment : ${target.environment}`);
  console.log(`  Host        : ${target.host}`);
  console.log(`  Device ID   : ${board.deviceId}`);
  console.log(`  Printer     : ${board.printerName ?? "(unclaimed)"} (${board.status})`);
  console.log(`  Current FW  : ${board.firmwareVersion ?? "v0.5 (no OTA)"}`);
  console.log(`  Action      : ${version ? `Target canary ${version}` : "Clear canary target"}`);
  console.log("");

  if (!(await confirmPrompt("Proceed? [y/N] "))) {
    console.log("Canceled.");
    return;
  }

  const patch = await callDeployment(target.origin, "/api/operator/firmware", {
    method: "PATCH",
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
    requestBody: { action: "canary", deviceId: board.deviceId, version },
  });
  if (patch.status !== 200 || !patch.body?.ok) {
    fail(
      `Canary update failed (HTTP ${patch.status}${patch.body?.error ? `: ${patch.body.error}` : ""}).`,
      "Fix the error above and try again.",
    );
  }
  done(patch.body.message);
}

async function handleRollout(args, preview, force) {
  const version = args[0];
  if (!version || !versionPattern.test(version)) {
    fail("Invalid or missing version.", "Run `pnpm firmware rollout <version> [--preview] [--force]`.");
  }
  const target = await resolveDeploymentTarget({ preview, createBypassIfMissing: false });
  const tokens = await mintOperatorToken(target.origin, "/api/operator");
  console.log(`\x1b[1mReceipty · firmware rollout\x1b[0m (${target.environment} · ${target.host})`);
  console.log("");
  console.log(`  Environment : ${target.environment}`);
  console.log(`  Host        : ${target.host}`);
  console.log(`  Target      : ${version}${force ? " (--force: skipping canary check)" : ""}`);
  console.log("");

  if (!(await confirmPrompt(`Roll out ${version} to all eligible OTA boards on ${target.host}? [y/N] `))) {
    console.log("Canceled.");
    return;
  }

  const patch = await callDeployment(target.origin, "/api/operator/firmware", {
    method: "PATCH",
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
    requestBody: { action: "rollout", version, force },
  });
  if (patch.status !== 200 || !patch.body?.ok) {
    fail(
      `Rollout failed (HTTP ${patch.status}${patch.body?.error ? `: ${patch.body.error}` : ""}).`,
      "Confirm at least one canary board updated successfully first (or pass --force).",
    );
  }
  done(patch.body.message);
}

async function handlePause(preview) {
  const target = await resolveDeploymentTarget({ preview, createBypassIfMissing: false });
  const tokens = await mintOperatorToken(target.origin, "/api/operator");
  console.log(`\x1b[1mReceipty · firmware pause\x1b[0m (${target.environment} · ${target.host})`);
  if (!(await confirmPrompt(`Pause fleet firmware rollout on ${target.host}? [y/N] `))) {
    console.log("Canceled.");
    return;
  }
  const patch = await callDeployment(target.origin, "/api/operator/firmware", {
    method: "PATCH",
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
    requestBody: { action: "pause" },
  });
  if (patch.status !== 200 || !patch.body?.ok) {
    fail(`Pause failed (HTTP ${patch.status}${patch.body?.error ? `: ${patch.body.error}` : ""}).`, "Try again.");
  }
  done(patch.body.message);
}

async function handleStatus(preview) {
  const target = await resolveDeploymentTarget({ preview, createBypassIfMissing: false });
  const tokens = await mintOperatorToken(target.origin, "/api/operator");
  const response = await callDeployment(target.origin, "/api/operator/firmware", {
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
  });
  if (response.status !== 200 || !response.body) {
    fail(
      `Could not load firmware status from ${target.host} (HTTP ${response.status}${response.body?.error ? `: ${response.body.error}` : ""}).`,
      "Deploy the latest code and verify Vercel OIDC authentication.",
    );
  }
  const { pinnedKeyCount, activeVersion, releases, boards } = response.body;
  console.log(`\x1b[1mReceipty · firmware status\x1b[0m (${target.environment} · ${target.host})`);
  console.log(`  Pinned signing keys : ${pinnedKeyCount}`);
  console.log(`  Active fleet target : ${activeVersion ?? "none (paused)"}`);
  console.log("\nReleases:");
  if (!releases.length) {
    console.log("  (none published)");
  } else {
    for (const rel of releases) {
      const marker = rel.active ? " [ACTIVE]" : "";
      console.log(`  ${rel.version} (build ${rel.build}, ${rel.bytes} bytes)${marker}`);
    }
  }
  console.log("\nActive boards:");
  if (!boards.length) {
    console.log("  (none)");
  } else {
    for (const board of boards) {
      const fw = board.firmwareVersion ? `${board.firmwareVersion} (build ${board.firmwareBuild})` : "v0.5 (USB upgrade needed)";
      const targetNote = board.targetFirmwareVersion ? ` · canary -> ${board.targetFirmwareVersion}` : "";
      const failedNote = board.lastFailedFirmwareBuild ? ` · failed build ${board.lastFailedFirmwareBuild}` : "";
      console.log(`  ${board.deviceId}  ${board.printerName ?? "(unclaimed)"}  ${fw}${targetNote}${failedNote}`);
    }
  }
}

async function main() {
  const { command, args, flags, booleans } = parseArgs(process.argv.slice(2));
  const preview = booleans.has("--preview");
  const force = booleans.has("--force");
  switch (command) {
    case "init-key":
      return handleInitKey(flags, booleans);
    case "release":
      return handleRelease(args, flags);
    case "upgrade-usb":
      return handleUpgradeUsb(flags);
    case "publish":
      return handlePublish(args, preview);
    case "canary":
      return handleCanary(args, preview);
    case "rollout":
      return handleRollout(args, preview, force);
    case "pause":
      return handlePause(preview);
    case "status":
      return handleStatus(preview);
    default:
      printUsage();
      if (command) process.exit(1);
  }
}

main().catch((error) => {
  console.error("\n\x1b[31m✗\x1b[0m " + (error instanceof Stop ? error.message : error.stack));
  process.exit(1);
});
