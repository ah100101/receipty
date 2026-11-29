"use server";
import { prototypeEnabled } from "@/lib/environment";
import { householdSession } from "@/lib/household/auth";
import { createScriptToken, maximumGrantLabelCharacters, revokePrinterGrant } from "./grants";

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

/** True when the signed-in person owned the token and it is now revoked. */
export async function revokePrinterGrantAction(printerGrantId: string): Promise<boolean> {
  if (prototypeEnabled() || typeof printerGrantId !== "string" || !uuidPattern.test(printerGrantId)) return false;
  const session = await householdSession();
  return !!session && revokePrinterGrant({ userId: session.user.id }, printerGrantId);
}
