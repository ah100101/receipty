import { and, eq, isNull } from "drizzle-orm";
import { householdUser, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { actingMemberSchema, readAgentServiceRequest } from "@/lib/agent/http";
import { fullModeEnabled } from "@/lib/environment";
import { noStore, problem } from "@/lib/print/http";

/**
 * Before each scheduled task runs, the agent asks whether the person who set it up may still use
 * this printer's agent, and how to speak as the printer. 503 means service mode (skip this run,
 * keep schedule enabled). 410 means the person left the printer (disable schedule for good).
 */
export async function POST(request: Request) {
  const member = await readAgentServiceRequest(request, actingMemberSchema, { allowServiceMode: true });
  if (member instanceof Response) return member;
  if (!fullModeEnabled())
    return problem(503, "Service Unavailable", { detail: "This installation runs in service mode, which has no built-in agent." });
  const [found] = await database()
    .select({
      personName: householdUser.name,
      printerName: printerOwnership.name,
      printerVoice: printerOwnership.voice,
    })
    .from(printerMember)
    .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
    .innerJoin(printerOwnership, and(eq(printerOwnership.id, printerMember.periodId), isNull(printerOwnership.closedAt)))
    .where(and(eq(printerMember.userId, member.userId), eq(printerMember.periodId, member.ownershipPeriodId)));
  if (!found)
    return problem(410, "Gone", { detail: "This person no longer belongs to that printer." });
  return Response.json(found, { headers: noStore });
}
