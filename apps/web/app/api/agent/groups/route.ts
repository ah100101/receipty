import { actingMemberSchema, actingPerson, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { memberGroups, readGroup } from "@/lib/household/groups";
import { noStore } from "@/lib/print/http";

/** The groups a person is in, with each group's printers and the people at them, for Eve to address a message. */
export async function POST(request: Request) {
  const member = await readAgentServiceRequest(request, actingMemberSchema);
  if (member instanceof Response) return member;
  const person = await actingPerson(member);
  if (!person) return notAMember();
  const groups = [];
  for (const { id } of await memberGroups(person.userId)) {
    const group = await readGroup(person, id);
    if (!group) continue;
    groups.push({
      id: group.id,
      name: group.name,
      printers: group.printers.map((printer) => ({ id: printer.id, name: printer.name, people: printer.members })),
    });
  }
  return Response.json({ groups }, { headers: noStore });
}
