import {
  ownDeploymentHeaders,
  serviceOrigin,
  verifyOperatorOidcToken,
  type OperatorOidcStatus,
  type VerifyOidcTokenFn,
} from "@receipty/shared/deployment";

export { ownDeploymentHeaders, serviceOrigin, verifyOperatorOidcToken, type OperatorOidcStatus, type VerifyOidcTokenFn };

/** The address an agent connects to. MCP access tokens are issued for exactly this address. */
export function mcpEndpoint(): string {
  return serviceOrigin() + "/mcp";
}

/**
 * Full mode, the default, is the print service with the built-in agent and the social app.
 * RECEIPTY_MODE=service runs the print service alone.
 */
export function fullModeEnabled(): boolean {
  const mode = process.env.RECEIPTY_MODE;
  if (mode !== undefined && mode !== "service")
    throw new Error('RECEIPTY_MODE accepts only "service". Leave it unset for full mode.');
  return mode !== "service";
}

/** Where a printer opens: its private chat in full mode, and its console in service mode. */
export function printerHomePath(printerId: string) {
  return "/printers/" + printerId + (fullModeEnabled() ? "" : "/console");
}

/**
 * The Web Push key pair for notifications on people's phones and computers. An installation
 * without one offers no notifications. Generate a pair with `npx web-push generate-vapid-keys`.
 */
export function pushNotificationKeys(): { publicKey: string; privateKey: string } | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey && !privateKey) return null;
  if (!publicKey || !privateKey) throw new Error("Set both NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither.");
  return { publicKey, privateKey };
}

/** Software printers for development and previews. They can enroll devices without an operator, so they never run in production. */
export function virtualPrintersEnabled(): boolean {
  const enabled = process.env.RECEIPTY_VIRTUAL_PRINTERS === "1";
  if (enabled && process.env.VERCEL_ENV === "production")
    throw new Error("RECEIPTY_VIRTUAL_PRINTERS must be disabled in production");
  return enabled;
}
