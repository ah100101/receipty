// Shared Vercel CLI & OIDC helpers for Receipty operator CLIs (`flash-printer`, `printers`, `firmware`).
// Never mints permanent Deployment Protection bypasses unless `createBypassIfMissing` is explicitly true
// (which is reserved for `flash-printer` provisioning boards that cannot authenticate with Vercel OIDC).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { exchangeVercelOidcToken } from "@vercel/oidc";

export const boardBypassNote = "Receipty printers";

export class Stop extends Error {}

/** Stops with what went wrong and what to do about it. */
export function fail(cause, fix) {
  throw new Stop(cause + "\n  Fix: " + fix);
}

export const done = (text) => console.log("  \x1b[32m✓\x1b[0m " + text);
export const note = (text) => console.log("  " + text);

export function run(command, args, { input, env } = {}) {
  const result = spawnSync(command, args, {
    input,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error?.code === "ENOENT") return null;
  if (result.error) throw result.error;
  return result;
}

export function vercel(args, options) {
  const result = run("vercel", args, options);
  if (!result)
    fail(
      "The Vercel CLI is not available.",
      "Run this command via `pnpm` from the repository root so it uses the repo's Vercel CLI.",
    );
  return result;
}

export function lastLine(result) {
  return (result.stderr || result.stdout || "").trim().split("\n").at(-1);
}

export function vercelApi(path, { method = "GET", body, scope } = {}) {
  const args = ["api", path, "--raw"];
  if (scope) args.push("--scope", scope);
  if (method !== "GET") args.push("-X", method);
  if (body) args.push("--input", "-");
  const result = vercel(args, { input: body ? JSON.stringify(body) : undefined });
  if (result.status !== 0)
    fail(
      `Vercel refused ${method} ${path}: ${lastLine(result)}`,
      "Check `pnpm exec vercel whoami` and that your account can manage this project.",
    );
  return JSON.parse(result.stdout);
}

export function isProtectedTarget(project, origin, preview) {
  const protection = project.ssoProtection?.deploymentType;
  const ssoBlocksTarget = preview
    ? Boolean(protection)
    : protection === "all" || (protection === "all_except_custom_domains" && origin.endsWith(".vercel.app"));
  return ssoBlocksTarget || Boolean(project.passwordProtection);
}

export function findBoardBypassSecret(project) {
  return (
    Object.entries(project.protectionBypass ?? {}).find(
      ([, value]) => value.scope === "automation-bypass" && value.note === boardBypassNote,
    )?.[0] ?? ""
  );
}

export function ensureBoardBypassSecret(project, projectId, scope) {
  let bypassSecret = findBoardBypassSecret(project);
  if (!bypassSecret) {
    const updated = vercelApi(`/v1/projects/${projectId}/protection-bypass`, {
      method: "PATCH",
      scope,
      body: { generate: { note: boardBypassNote } },
    });
    bypassSecret = findBoardBypassSecret(updated);
    if (!bypassSecret) {
      fail(
        "Vercel did not create the bypass for printers.",
        `Create a Protection Bypass for Automation named "${boardBypassNote}" in the project settings.`,
      );
    }
  }
  return bypassSecret;
}

export function obtainRawVercelOidcToken() {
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
    fail(
      "The Vercel CLI returned an invalid OIDC token response.",
      "Update the Vercel CLI with `pnpm install`, then run this again.",
    );
  }
  return rawToken;
}

export async function mintOperatorToken(origin, audiencePath, { skipCache = false } = {}) {
  const rawOidcToken = obtainRawVercelOidcToken();
  try {
    const bearerToken = await exchangeVercelOidcToken({
      token: rawOidcToken,
      audience: `${origin}${audiencePath}`,
      skipCache,
    });
    return { bearerToken, rawOidcToken };
  } catch (error) {
    fail(
      `Could not exchange the Vercel OIDC token for ${origin}: ${error instanceof Error ? error.message : String(error)}`,
      "Check your connection and confirm OIDC Federation is enabled on this Vercel project.",
    );
  }
}

export async function callDeployment(
  origin,
  path,
  {
    method = "GET",
    bearerToken = "",
    rawOidcToken = "",
    bypassSecret = "",
    requestBody,
    rawBody,
    headers = {},
    timeoutMs = 15_000,
  } = {},
) {
  let response;
  try {
    response = await fetch(origin + path, {
      method,
      redirect: "manual",
      headers: {
        ...(bearerToken ? { authorization: "Bearer " + bearerToken } : {}),
        ...(bypassSecret ? { "x-vercel-protection-bypass": bypassSecret } : {}),
        ...(!bypassSecret && rawOidcToken ? { "x-vercel-trusted-oidc-idp-token": rawOidcToken } : {}),
        ...(requestBody !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: rawBody !== undefined ? rawBody : requestBody !== undefined ? JSON.stringify(requestBody) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { status: 0, body: null, text: "", networkError: error instanceof Error ? error.message : String(error) };
  }
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body, text, networkError: null };
}

async function fetchCanonicalOrigin(origin, { bypassSecret = "", rawOidcToken = "" } = {}) {
  const metadata = await callDeployment(origin, "/.well-known/oauth-protected-resource/mcp", {
    bypassSecret,
    rawOidcToken,
  });
  if (metadata.status === 0) {
    fail(
      `Could not reach ${origin}: ${metadata.networkError}`,
      "Check your internet connection and verify the deployment is live.",
    );
  }
  if (metadata.status >= 300 && metadata.status < 400) {
    fail(
      `${origin} redirected (HTTP ${metadata.status}) instead of serving directly.`,
      "Printers refuse HTTP redirects. Verify the canonical non-redirecting domain in Vercel.",
    );
  }
  if (metadata.status !== 200) {
    fail(
      `${origin} answered HTTP ${metadata.status} when checking its canonical origin metadata.`,
      "Deploy the latest code and verify the deployment is healthy.",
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

export async function resolveDeploymentTarget({ preview = false, createBypassIfMissing = false } = {}) {
  const environment = preview ? "preview" : "production";
  const whoami = vercel(["whoami"]);
  if (whoami.status !== 0) fail("You are not signed in to the Vercel CLI.", "Run `pnpm exec vercel login`.");
  const username =
    whoami.stdout
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("<")) ?? "your account";

  let link;
  try {
    link = JSON.parse(readFileSync(".vercel/project.json", "utf8"));
  } catch {
    fail("This folder is not linked to a Vercel project.", "Run `pnpm exec vercel link` and choose your Receipty project.");
  }
  const scope = typeof link.orgId === "string" && link.orgId.startsWith("team_") ? link.orgId : undefined;
  const project = vercelApi(`/v9/projects/${link.projectId}`, { scope });

  let origin;
  let servingHosts = [];
  if (preview) {
    const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"])?.stdout.trim();
    if (!branch) fail("Could not determine the current Git branch.", "Run this command inside the Git repository.");
    const { deployments } = vercelApi(`/v6/deployments?projectId=${link.projectId}&target=preview&limit=20`, { scope });
    const latest = deployments.find(
      (candidate) => candidate.meta?.githubCommitRef === branch && candidate.state === "READY",
    );
    if (!latest)
      fail(
        `No ready preview for the branch ${branch}.`,
        "Push the branch and wait for its preview to finish building.",
      );
    const deployment = vercelApi(`/v13/deployments/${latest.uid}`, { scope });
    const branchAlias = deployment.alias?.find((alias) => alias.includes("-git-"));
    if (!branchAlias) fail("This preview has no branch address.", "Deploy the preview from a Git branch.");
    origin = "https://" + branchAlias;
  } else {
    const { domains } = vercelApi(`/v9/projects/${link.projectId}/domains`, { scope });
    servingHosts = domains
      .filter((domain) => domain.verified && !domain.redirect && !domain.gitBranch)
      .map((domain) => domain.name);
    const custom = servingHosts.filter((name) => !name.endsWith(".vercel.app"));
    const host = (custom.length ? custom : servingHosts).sort((a, b) => a.length - b.length)[0];
    if (!host) fail("This project has no production domain.", "Add a domain to the project in Vercel.");
    origin = "https://" + host;
  }

  let protectedTarget = isProtectedTarget(project, origin, preview);
  let bypassSecret = protectedTarget
    ? createBypassIfMissing
      ? ensureBoardBypassSecret(project, link.projectId, scope)
      : findBoardBypassSecret(project)
    : "";
  const rawOidcToken = protectedTarget && !bypassSecret ? obtainRawVercelOidcToken() : "";

  let canonicalOrigin = await fetchCanonicalOrigin(origin, { bypassSecret, rawOidcToken });
  if (canonicalOrigin !== origin) {
    const canonicalHost = new URL(canonicalOrigin).host;
    if (!preview && servingHosts.includes(canonicalHost)) {
      origin = canonicalOrigin;
      protectedTarget = isProtectedTarget(project, origin, preview);
      bypassSecret = protectedTarget
        ? createBypassIfMissing
          ? ensureBoardBypassSecret(project, link.projectId, scope)
          : findBoardBypassSecret(project)
        : "";
      canonicalOrigin = await fetchCanonicalOrigin(origin, { bypassSecret, rawOidcToken });
    }
    if (canonicalOrigin !== origin) {
      fail(
        `${origin} reports canonical origin ${canonicalOrigin}.`,
        "Set RECEIPTY_SERVICE_ORIGIN (or configure domain redirects) and redeploy so the service's origin matches.",
      );
    }
  }

  return {
    username,
    project,
    projectId: link.projectId,
    scope,
    environment,
    origin,
    host: new URL(origin).host,
    protectedTarget,
    bypassSecret,
    rawOidcToken,
  };
}

/**
 * Resolves a full UUID or an unambiguous >= 8 hex character prefix across ALL board rows (including revoked).
 */
export function resolveDevicePrefix(boards, query) {
  if (typeof query !== "string") return { outcome: "invalid_prefix" };
  const normalized = query.trim().toLowerCase();
  const hexOnly = normalized.replace(/-/g, "");
  if (!/^[0-9a-f-]+$/.test(normalized) || hexOnly.length < 8 || normalized.length > 36) {
    return { outcome: "invalid_prefix" };
  }
  const exact = boards.find((board) => board.deviceId.toLowerCase() === normalized);
  if (exact) return { outcome: "matched", board: exact };
  const matches = boards.filter((board) => {
    const id = board.deviceId.toLowerCase();
    return id.startsWith(normalized) || id.replace(/-/g, "").startsWith(hexOnly);
  });
  if (matches.length === 0) return { outcome: "not_found" };
  if (matches.length > 1) return { outcome: "ambiguous", matches };
  return { outcome: "matched", board: matches[0] };
}
