import { and, eq, isNull } from "drizzle-orm";
import { deviceRegistration, householdUser, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { actingMemberSchema, readAgentServiceRequest } from "@/lib/agent/http";
import { noStore, problem } from "@/lib/print/http";

/**
 * Before each scheduled task runs, the agent asks whether the person who set it up may still use
 * this printer's agent, and how to speak as the printer. 503 means service mode (skip this run,
 * keep schedule enabled). 410 means the person left the printer (disable schedule for good).
 */
export async function POST(request: Request) {
  const member = await readAgentServiceRequest(request, actingMemberSchema);
  if (member instanceof Response) return member;
  const [found] = await database()
    .select({
      personName: householdUser.name,
      printerName: printerOwnership.name,
      printerVoice: printerOwnership.voice,
    })
    .from(printerMember)
    .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
    .innerJoin(printerOwnership, and(eq(printerOwnership.id, printerMember.periodId), isNull(printerOwnership.closedAt)))
    .innerJoin(
      deviceRegistration,
      and(eq(deviceRegistration.deviceId, printerOwnership.deviceId), isNull(deviceRegistration.revokedAt)),
    )
    .where(and(eq(printerMember.userId, member.userId), eq(printerMember.periodId, member.ownershipPeriodId)));
  if (!found)
    return problem(410, "Gone", { detail: "This person no longer belongs to that printer." });
  return Response.json(found, { headers: noStore });
}
