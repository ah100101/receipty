import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, callPrintService, printServiceError } from "../lib/printswarm";

type Groups = {
  groups: {
    id: string;
    name: string;
    printers: { id: string; name: string; people: { userId: string; name: string }[] }[];
  }[];
};

export default defineTool({
  description:
    "Lists the groups this person is in, with each group's printers and the people at each printer. Call it before sending a slip to a group or to someone in one, to find the IDs.",
  inputSchema: z.object({}),
  label: {
    start: () => "Look up groups",
    complete: (_input, output: Groups) => `Looked up ${output.groups.length} ${output.groups.length === 1 ? "group" : "groups"}`,
  },
  async execute(_input, ctx) {
    const response = await callPrintService("groups", actingMember(ctx.session), ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as Groups;
  },
});
