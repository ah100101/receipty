import { defineDynamicSchedules, type ScheduleScopeContext } from "eve/schedules";
import { z } from "zod";
import receiptyChannel from "../channels/receipty";
import { callPrintService, formatLocalNow, printServiceError, printServiceJson } from "../lib/receipty";

// Slips a person asks for later or on repeat: "every weekday at 7, print my day". Each run is one
// turn of the agent, as the person who set it up, in a new session nobody watches. It prints
// straight away, and its spend counts against the printer's allowance like any other turn.

/** The person and printer of a chat that manages schedules. Scheduled runs may not manage them. */
function chatMember(context: ScheduleScopeContext) {
  if (context.session.schedule) return null;
  const caller = context.session.auth.current;
  const ownershipPeriodId = caller?.attributes.ownershipPeriodId;
  if (caller?.authenticator !== "receipty" || typeof ownershipPeriodId !== "string") return null;
  const timeZone = caller.attributes.timeZone;
  return { userId: caller.principalId, ownershipPeriodId, timeZone: typeof timeZone === "string" ? timeZone : "UTC" };
}

const noTap = () => "not-applicable" as const;

export default defineDynamicSchedules({
  // The stored schedules belong to this name, so it stays fixed if the file moves.
  id: "slips",
  description:
    "Slips this person wants on this printer later or on repeat. When one runs, you do its task again with fresh information and print the result. Use the person's time zone from the turn context.",
  inputSchema: z
    .object({
      task: z
        .string()
        .min(1)
        .max(1000)
        .describe("What to do and print each time, as an instruction to yourself. For example: \"Print today's weather in Leeds and the open tasks on the Today list.\""),
    })
    .strict(),
  // Each person manages their own schedules for the printer whose chat they are in.
  scope: (context) => {
    const member = chatMember(context);
    return member && [member.userId, member.ownershipPeriodId];
  },
  // Prints by default: setting one up in chat needs no extra tap, and the chat shows each change.
  approval: {
    create: noTap,
    update: noTap,
    enable: noTap,
    disable: noTap,
    invoke: noTap,
    delete: noTap,
  },
  preparePayload(input, context) {
    const member = chatMember(context);
    if (!member) throw new Error("Only a person chatting with their printer can schedule a slip.");
    return { task: input.task, ownershipPeriodId: member.ownershipPeriodId, timeZone: member.timeZone };
  },
  async auth({ principal, payload, schedule }) {
    const response = await callPrintService("scheduled-slip-runs", {
      userId: principal.principalId,
      ownershipPeriodId: payload.ownershipPeriodId,
    });
    // The installation is temporarily in service mode: skip this occurrence without disabling the schedule.
    if (response.status === 503) return null;
    // The person left the printer: stop this schedule for good.
    if (response.status === 410) {
      await schedule.disable();
      return null;
    }
    // Anything else is an outage, so eve retries rather than reading it as a refusal.
    if (!response.ok) throw await printServiceError(response);
    const { personName, printerName, printerVoice } = (await response.json()) as {
      personName: string;
      printerName: string;
      printerVoice: string;
    };
    return {
      attributes: { ownershipPeriodId: payload.ownershipPeriodId, personName, printerName, printerVoice, timeZone: payload.timeZone },
    };
  },
  async run({ payload, occurrence, to }) {
    // With the month's allowance spent, skip cleanly. The chat's allowance shows why nothing printed.
    const allowance = await printServiceJson<{ exhausted: boolean }>("allowance", {
      ownershipPeriodId: payload.ownershipPeriodId,
    });
    if (allowance.exhausted) return;
    const localNow = formatLocalNow(payload.timeZone);
    await to(receiptyChannel, { occurrenceId: occurrence.executionId }).send(
      [
        `It is time for the scheduled slip "${occurrence.displayName ?? occurrence.name}".`,
        localNow && `The person's time zone is ${payload.timeZone}, where it is now ${localNow}.`,
        "Nobody is watching this chat, so do not ask anything. Do the task with fresh information, then print the result once with print_on_my_printer.",
        "",
        "Task: " + payload.task,
      ]
        .filter((line) => typeof line === "string")
        .join("\n"),
      { idempotencyKey: "scheduled-slip:" + occurrence.executionId, title: occurrence.displayName ?? "Scheduled slip" },
    );
  },
});
