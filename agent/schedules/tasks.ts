import { defineDynamicSchedules, type ScheduleScopeContext } from "eve/schedules";
import { never } from "eve/tools/approval";
import { z } from "zod";
import receiptyChannel from "../channels/receipty";
import { callPrintService, formatLocalNow, printServiceError, printServiceJson } from "../lib/receipty";

// Tasks a person asks for later or on repeat: "every weekday at 7, research AI news and print a
// briefing", "every Sunday night, add weekly chores to the House list", or "check the snow forecast
// at 6 and print a slip only if it's snowing". Each run is one unattended turn of the agent in a new
// session whose summary (and any slips it printed) is saved in the person's Chats.

/** The person and printer of a chat that manages schedules. Scheduled runs may not manage them. */
function chatMember(context: ScheduleScopeContext) {
  if (context.session.schedule) return null;
  const caller = context.session.auth.current;
  const ownershipPeriodId = caller?.attributes.ownershipPeriodId;
  if (caller?.authenticator !== "receipty" || typeof ownershipPeriodId !== "string") return null;
  const timeZone = caller.attributes.timeZone;
  return { userId: caller.principalId, ownershipPeriodId, timeZone: typeof timeZone === "string" ? timeZone : "UTC" };
}

export default defineDynamicSchedules({
  // The stored schedules belong to this name, so it stays fixed if the file moves.
  id: "tasks",
  description:
    "Tasks this person wants you to run later or on repeat — such as researching news or topics, printing a briefing, checking something and printing only if a condition is met, or updating to-do lists and memory. Use the person's time zone from the turn context.",
  inputSchema: z
    .object({
      task: z
        .string()
        .min(1)
        .max(1000)
        .describe(
          "What to do each time, as an instruction to yourself, including whether (or when) to print a receipt. For example: \"Search the top renewable-energy news, read the key articles, and print a short briefing\" or \"Add weekly chores to the House to-do list without printing.\"",
        ),
    })
    .strict(),
  // Each person manages their own schedules for the printer whose chat they are in.
  scope: (context) => {
    const member = chatMember(context);
    return member && [member.userId, member.ownershipPeriodId];
  },
  // Setting a schedule up in chat needs no extra tap, and the chat shows each change.
  approval: {
    create: never(),
    update: never(),
    enable: never(),
    disable: never(),
    invoke: never(),
    delete: never(),
  },
  preparePayload(input, context) {
    const member = chatMember(context);
    if (!member) throw new Error("Only a person chatting with their printer can schedule a task.");
    return { task: input.task, ownershipPeriodId: member.ownershipPeriodId, timeZone: member.timeZone };
  },
  async auth({ principal, payload, occurrence, schedule }) {
    const response = await callPrintService("scheduled-runs", {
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
      attributes: {
        ownershipPeriodId: payload.ownershipPeriodId,
        personName,
        printerName,
        printerVoice,
        timeZone: payload.timeZone,
        scheduleTitle: occurrence.displayName ?? occurrence.name,
        scheduleTask: payload.task,
      },
    };
  },
  async run({ payload, occurrence, to }) {
    // With the month's allowance spent, skip cleanly. The chat's allowance shows why nothing ran.
    const allowance = await printServiceJson<{ exhausted: boolean }>("allowance", {
      ownershipPeriodId: payload.ownershipPeriodId,
    });
    if (allowance.exhausted) return;
    const localNow = formatLocalNow(payload.timeZone);
    await to(receiptyChannel, { occurrenceId: occurrence.executionId }).send(
      [
        `It is time for the scheduled task "${occurrence.displayName ?? occurrence.name}".`,
        localNow && `The person's time zone is ${payload.timeZone}, where it is now ${localNow}.`,
        "Nobody is watching live, so do not ask anything. Do the task with fresh information. Print with print_on_my_printer only when the task asks for paper (and its condition, if any, is met). End with a brief summary of what you did or found.",
        "",
        "Task: " + payload.task,
      ]
        .filter((line) => typeof line === "string")
        .join("\n"),
      { idempotencyKey: "scheduled-task:" + occurrence.executionId, title: occurrence.displayName ?? "Scheduled task" },
    );
  },
});
