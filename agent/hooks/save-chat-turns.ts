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
      const personText = deliveries(ctx.view, { turnId })
        .flatMap((delivery) => delivery.parts ?? [])
        .flatMap((part) => (part.kind === "text" ? [part.text] : []))
        .join("\n\n");
      // Every turn starts with words from the chat. Answers to a print's countdown join the turn they belong to.
      if (!personText) throw new Error(`Turn ${turnId} settled without any words from the person, so it cannot be saved.`);
      const replyMarkdown = reply(ctx.view, turnId)
        .filter((part) => part.kind === "text")
        .map((part) => {
          if (typeof part.value !== "string") throw new Error(`Reply part ${part.partId} of turn ${turnId} has no text to save.`);
          return part.value;
        })
        .join("\n\n");
      const printJobIds = calls(ctx.view, { turnId, name: "print_on_my_printer" }).flatMap((observed) => {
        const printed = toolResultFrom(observed, printOnMyPrinter);
        return printed ? [printed.output.id] : [];
      });
      const response = await callPrintService("chat-turns", {
        ...actingMember(ctx.session),
        eveSessionId: ctx.session.id,
        eveTurnId: turnId,
        personText,
        replyMarkdown,
        printJobIds,
      });
      if (!response.ok) throw await printServiceError(response);
    },
  },
});
