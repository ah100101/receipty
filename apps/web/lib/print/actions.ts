"use server";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { createScriptToken, maximumGrantLabelCharacters, revokePrinterGrant } from "./grants";
import { approveMcpConnection, declineMcpConnection } from "./mcp-connection";

export type CreateScriptTokenResult =
  | { outcome: "created"; scriptToken: string }
  | { outcome: "refused"; reason: string };

/**
 * Creates a script token for one of the signed-in person's printers, then refreshes the page to list it.
 * The token is returned this once.
 */
export async function createScriptTokenAction(printerId: string, displayLabel: string): Promise<CreateScriptTokenResult> {
  if (!isUuid(printerId) || typeof displayLabel !== "string")
    return { outcome: "refused", reason: "This request is not valid." };
  const label = displayLabel.trim();
  if (!label || label.length > maximumGrantLabelCharacters)
    return { outcome: "refused", reason: `Name the token with 1 to ${maximumGrantLabelCharacters} characters.` };
  const session = await householdSession();
  if (!session) return { outcome: "refused", reason: "Sign in again to create a token." };
  const created = await createScriptToken({ userId: session.user.id }, printerId, label);
  if (!created) return { outcome: "refused", reason: "You no longer have access to this printer." };
  refresh();
  return { outcome: "created", scriptToken: created.scriptToken };
}

export type McpConnectionDecision =
  | { outcome: "decided"; continueAt: string }
  | { outcome: "refused"; reason: string };

const expiredConnectionRequest: McpConnectionDecision = {
  outcome: "refused",
  reason: "This connection request has expired. Start again from your agent.",
};

/** Lets an MCP client print on one of the signed-in person's printers. `continueAt` hands the browser back to the client. */
export async function approveMcpConnectionAction(
  signedOAuthQuery: string,
  printerId: string,
): Promise<McpConnectionDecision> {
  if (typeof signedOAuthQuery !== "string" || !isUuid(printerId))
    return { outcome: "refused", reason: "This request is not valid." };
  const session = await householdSession();
  if (!session) return { outcome: "refused", reason: "Sign in again to connect." };
  const continueAt = await approveMcpConnection({ userId: session.user.id }, signedOAuthQuery, printerId, await headers());
  return continueAt ? { outcome: "decided", continueAt } : expiredConnectionRequest;
}

/** Refuses an MCP client's request. `continueAt` hands the browser back to the client with the refusal. */
export async function declineMcpConnectionAction(signedOAuthQuery: string): Promise<McpConnectionDecision> {
  if (typeof signedOAuthQuery !== "string")
    return { outcome: "refused", reason: "This request is not valid." };
  if (!(await householdSession())) return { outcome: "refused", reason: "Sign in again to continue." };
  const continueAt = await declineMcpConnection(signedOAuthQuery, await headers());
  return continueAt ? { outcome: "decided", continueAt } : expiredConnectionRequest;
}

/** Revokes the signed-in person's token or connection. Null when revoked, and then the page refreshes. Otherwise why not. */
export async function revokePrinterGrantAction(printerGrantId: string): Promise<{ reason: string } | null> {
  if (!isUuid(printerGrantId)) return { reason: "This connection could not be found." };
  const session = await householdSession();
  if (!session) return { reason: "Sign in again to revoke this connection." };
  // Only its owner sees a connection, so one that is not revoked now was revoked already.
  if (!(await revokePrinterGrant({ userId: session.user.id }, printerGrantId))) return { reason: "This connection is already revoked." };
  refresh();
  return null;
}
