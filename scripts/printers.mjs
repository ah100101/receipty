// Operator board inventory and revocation CLI:
//   pnpm printers [--preview] [--all]
//   pnpm printers revoke <deviceId-or-8+-char-prefix> [--preview]
import { createInterface } from "node:readline/promises";
import {
  Stop,
  callDeployment,
  done,
  fail,
  mintOperatorToken,
  resolveDeploymentTarget,
  resolveDevicePrefix,
} from "./lib/vercel-operator.mjs";

const rawArgs = process.argv.slice(2);
const preview = rawArgs.includes("--preview");
const includeAll = rawArgs.includes("--all");
const positional = rawArgs.filter((arg) => !arg.startsWith("--"));
const unknownFlags = rawArgs.filter((arg) => arg.startsWith("--") && arg !== "--preview" && arg !== "--all");

function formatLastSeen(iso) {
  if (!iso) return "never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSeconds < 90) return "just now";
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 48) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function formatTable(rows) {
  const headers = ["DEVICE ID", "STATUS", "PRINTER", "MEMBERS", "LAST SEEN", "FIRMWARE"];
  const cells = rows.map((row) => [
    row.deviceId,
    row.status,
    row.printerName ?? "-",
    String(row.memberCount ?? 0),
    formatLastSeen(row.lastSeenAt),
    row.firmwareVersion
      ? row.targetFirmwareVersion
        ? `${row.firmwareVersion} -> ${row.targetFirmwareVersion}`
        : row.firmwareVersion
      : "v0.5",
  ]);
  const widths = headers.map((header, i) => Math.max(header.length, ...cells.map((row) => row[i].length)));
  const render = (cols) => cols.map((col, i) => col.padEnd(widths[i])).join("  ");
  return [render(headers), render(widths.map((w) => "-".repeat(w))), ...cells.map(render)].join("\n");
}

async function fetchPrinters(target, tokens, { all }) {
  const response = await callDeployment(target.origin, `/api/operator/printers${all ? "?all=1" : ""}`, {
    bearerToken: tokens.bearerToken,
    rawOidcToken: tokens.rawOidcToken,
    bypassSecret: target.bypassSecret,
  });
  if (response.status === 0) {
    fail(`Could not reach ${target.origin}: ${response.networkError}`, "Check your internet connection and try again.");
  }
  if (response.status !== 200 || !Array.isArray(response.body?.printers)) {
    fail(
      `${target.origin} answered HTTP ${response.status}${response.body?.error ? `: ${response.body.error}` : ""}`,
      "Deploy the latest code, confirm Vercel System Environment Variables and OIDC Federation are enabled, then try again.",
    );
  }
  return response.body.printers;
}

async function main() {
  if (unknownFlags.length) {
    fail(
      `Unsupported flag: ${unknownFlags.join(" ")}`,
      "Use `pnpm printers [--preview] [--all]` or `pnpm printers revoke <deviceId-or-prefix> [--preview]`.",
    );
  }
  const command = positional[0];
  if (command && command !== "revoke") {
    fail(
      `Unknown command: ${command}`,
      "Use `pnpm printers [--preview] [--all]` or `pnpm printers revoke <deviceId-or-prefix> [--preview]`.",
    );
  }

  const target = await resolveDeploymentTarget({ preview, createBypassIfMissing: false });
  const tokens = await mintOperatorToken(target.origin, "/api/operator");

  console.log(`\x1b[1mReceipty · printers\x1b[0m (${target.environment} · ${target.host})`);

  if (command === "revoke") {
    const query = positional[1];
    if (!query || positional.length > 2) {
      fail(
        "Missing or extra arguments for revoke.",
        "Run `pnpm printers revoke <deviceId-or-8+-char-prefix> [--preview]`.",
      );
    }
    const allPrinters = await fetchPrinters(target, tokens, { all: true });
    const match = resolveDevicePrefix(allPrinters, query);
    if (match.outcome === "invalid_prefix") {
      fail(
        `Invalid device ID or prefix: "${query}".`,
        "Pass a full UUID or at least 8 hex characters from `pnpm printers`.",
      );
    }
    if (match.outcome === "not_found") {
      fail(`No board matches "${query}" on ${target.host}.`, "Run `pnpm printers --all` to list registered boards.");
    }
    if (match.outcome === "ambiguous") {
      fail(
        `Prefix "${query}" matches ${match.matches.length} boards:\n` +
          match.matches.map((board) => `  - ${board.deviceId} (${board.status})`).join("\n"),
        "Pass a longer prefix or the full device UUID.",
      );
    }
    const board = match.board;
    if (board.status === "revoked") {
      fail(`Board ${board.deviceId} is already revoked on ${target.host}.`, "No action needed.");
    }

    console.log("");
    console.log(`  Environment : ${target.environment}`);
    console.log(`  Host        : ${target.host}`);
    console.log(`  Device ID   : ${board.deviceId}`);
    console.log(`  Status      : ${board.status}`);
    console.log(`  Printer     : ${board.printerName ?? "(unclaimed)"} (${board.memberCount} members)`);
    console.log("");

    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (
      await prompt.question("Revoke this board permanently and close its household printer? [y/N] ")
    )
      .trim()
      .toLowerCase();
    prompt.close();
    if (answer !== "y" && answer !== "yes") {
      console.log("Canceled.");
      return;
    }

    const result = await callDeployment(target.origin, `/api/operator/printers/${board.deviceId}`, {
      method: "DELETE",
      bearerToken: tokens.bearerToken,
      rawOidcToken: tokens.rawOidcToken,
      bypassSecret: target.bypassSecret,
    });
    if (result.status !== 200 || result.body?.revoked !== true) {
      fail(
        `Failed to revoke ${board.deviceId} (HTTP ${result.status}${result.body?.error ? `: ${result.body.error}` : ""}).`,
        "Check your connection and try again.",
      );
    }
    done(`Revoked board ${board.deviceId} on ${target.host}.`);
    return;
  }

  const printers = await fetchPrinters(target, tokens, { all: includeAll });
  if (!printers.length) {
    console.log(includeAll ? "\nNo registered boards." : "\nNo active boards. Run with `--all` to include revoked boards.");
    return;
  }
  console.log("\n" + formatTable(printers));
}

main().catch((error) => {
  console.error("\n\x1b[31m✗\x1b[0m " + (error instanceof Stop ? error.message : error.stack));
  process.exit(1);
});
