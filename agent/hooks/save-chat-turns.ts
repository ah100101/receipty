import { calls, deliveries, reply } from "eve/events";
import { defineHook } from "eve/hooks";
import { toolResultFrom } from "eve/tools";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";
import printOnMyPrinter from "../tools/print_on_my_printer";

// eve deletes a chat's transcript when its session ends, so the app keeps its own copy for the
// person's chat history: what they wrote, Eve's reply and the slips Eve printed. Searches, previews
// and other steps are not kept.

/** Saves each finished turn of a chat in the app. */
export default defineHook({
  events: {
    async "turn.settled"(event, ctx) {
      // A scheduled slip's run is not a chat. Its slip shows wherever the printer's slips do.
      if (ctx.session.schedule) return;
      const turnId = event.data.turnId;
      const printJobIds = calls(ctx.view, { turnId, name: "print_on_my_printer" }).flatMap((observed) => {
        const printed = toolResultFrom(observed, printOnMyPrinter);
        return printed ? [printed.output.id] : [];
      });
      // Skip failed/cancelled turns unless a slip already printed during the turn.
      if (event.data.outcome !== "completed" && !printJobIds.length) return;
      const personText = deliveries(ctx.view, { turnId })
        .flatMap((delivery) => delivery.parts ?? [])
        .flatMap((part) => (part.kind === "text" ? [part.text] : []))
        .join("\n\n");
      if (!personText) return;
      const replyMarkdown = reply(ctx.view, turnId)
        .filter((part) => part.kind === "text")
        .map((part) => (typeof part.value === "string" ? part.value : ""))
        .filter(Boolean)
        .join("\n\n");
      const response = await callPrintService(
        "chat-turns",
        {
          ...actingMember(ctx.session),
          eveSessionId: ctx.session.id,
          eveTurnId: turnId,
          personText,
          replyMarkdown,
          printJobIds,
        },
        ctx.occurrence.abortSignal,
      );
      if (!response.ok) throw await printServiceError(response);
    },
  },
});
