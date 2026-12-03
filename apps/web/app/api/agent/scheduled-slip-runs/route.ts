import { actingMemberSchema, actingPerson, readAgentServiceRequest } from "@/lib/agent/http";
import { fullModeEnabled } from "@/lib/environment";
import { memberPrinters } from "@/lib/household/membership";
import { noStore, problem } from "@/lib/print/http";

/**
 * Before each scheduled slip runs, the agent asks whether the person who set it up may still use
 * this printer's agent, and how to speak as the printer. 410 means never again: the agent pauses
 * the schedule. agent/schedules/slips.ts calls it.
 */
export async function POST(request: Request) {
  const member = await readAgentServiceRequest(request, actingMemberSchema);
  if (member instanceof Response) return member;
  if (!fullModeEnabled())
    return problem(410, "Gone", { detail: "This installation runs in service mode, which has no built-in agent." });
  const person = await actingPerson(member);
  const [printer] = person ? await memberPrinters(member.userId, member.ownershipPeriodId) : [];
  if (!person || !printer)
    return problem(410, "Gone", { detail: "This person no longer belongs to that printer." });
  return Response.json(
    { personName: person.name, printerName: printer.name, printerVoice: printer.voice },
    { headers: noStore },
  );
}
