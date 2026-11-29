"use server";
import { headers } from "next/headers";
import { prototypeEnabled } from "@/lib/environment";
import { householdSession } from "@/lib/household/session";
import { createScriptToken, maximumGrantLabelCharacters, revokePrinterGrant } from "./grants";
import { approveMcpConnection, declineMcpConnection } from "./mcp-connection";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export type CreateScriptTokenResult =
  | { outcome: "created"; scriptToken: string }
  | { outcome: "refused"; reason: string };

/** Creates a script token for one of the signed-in person's printers. The token is returned this once. */
export async function createScriptTokenAction(printerId: string, displayLabel: string): Promise<CreateScriptTokenResult> {
  if (prototypeEnabled()) return { outcome: "refused", reason: "Tokens are unavailable in the prototype." };
  if (typeof printerId !== "string" || !uuidPattern.test(printerId) || typeof displayLabel !== "string")
    return { outcome: "refused", reason: "This request is not valid." };
  const label = displayLabel.trim();
  if (!label || label.length > maximumGrantLabelCharacters)
    return { outcome: "refused", reason: `Name the token with 1 to ${maximumGrantLabelCharacters} characters.` };
  const session = await householdSession();
  if (!session) return { outcome: "refused", reason: "Sign in again to create a token." };
  const created = await createScriptToken({ userId: session.user.id }, printerId, label);
  if (!created) return { outcome: "refused", reason: "You no longer have access to this printer." };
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
  if (
    prototypeEnabled() ||
    typeof signedOAuthQuery !== "string" ||
    typeof printerId !== "string" ||
    !uuidPattern.test(printerId)
  )
    return { outcome: "refused", reason: "This request is not valid." };
  const session = await householdSession();
  if (!session) return { outcome: "refused", reason: "Sign in again to connect." };
  const continueAt = await approveMcpConnection({ userId: session.user.id }, signedOAuthQuery, printerId, await headers());
  return continueAt ? { outcome: "decided", continueAt } : expiredConnectionRequest;
}

/** Refuses an MCP client's request. `continueAt` hands the browser back to the client with the refusal. */
export async function declineMcpConnectionAction(signedOAuthQuery: string): Promise<McpConnectionDecision> {
  if (prototypeEnabled() || typeof signedOAuthQuery !== "string")
    return { outcome: "refused", reason: "This request is not valid." };
  if (!(await householdSession())) return { outcome: "refused", reason: "Sign in again to continue." };
  const continueAt = await declineMcpConnection(signedOAuthQuery, await headers());
  return continueAt ? { outcome: "decided", continueAt } : expiredConnectionRequest;
}

/** True when the signed-in person owned the token or connection and it is now revoked. */
export async function revokePrinterGrantAction(printerGrantId: string): Promise<boolean> {
  if (prototypeEnabled() || typeof printerGrantId !== "string" || !uuidPattern.test(printerGrantId)) return false;
  const session = await householdSession();
  return !!session && revokePrinterGrant({ userId: session.user.id }, printerGrantId);
}
