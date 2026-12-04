import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { readMemberGroups } from "@/lib/household/groups";
import { noStore } from "@/lib/print/http";

/** The groups a person is in, with each group's printers and the people at them, for Eve to address a message. */
export async function POST(request: Request) {
  return withAgentMember(request, actingMemberSchema, async (_member, person) => {
    const groups = (await readMemberGroups(person)).map((group) => ({
      id: group.id,
      name: group.name,
      printers: group.printers.map((printer) => ({ id: printer.id, name: printer.name, people: printer.members })),
    }));
    return Response.json({ groups }, { headers: noStore });
  });
}
