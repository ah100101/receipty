import {
  day,
  fixtureFeed,
  groups,
  hour,
  lists,
  printers,
  PROTOTYPE_NOW,
  type Delivery,
  type QuietRange,
  type Group,
  type PersonId,
  type Printer,
} from "./fixtures";
import { messageDocument, type PrintDocument } from "./print-document";
export type Connection = {
  fixture?: boolean;
  id: string;
  name: string;
  kind: "MCP" | "Token";
  printerId: string;
};
export type Approval = {
  personId?: PersonId;
  id: string;
  owner: PersonId;
  printerId: string;
  groupId: string;
  destinations: string[];
  document: PrintDocument;
  deadline: number;
  outcome?: string;
};
export type ChatTurn = {
  toolCallId?: string;
  jobId?: string;
  role: "user" | "assistant";
  text: string;
  approvalId?: string;
  document?: PrintDocument;
};
export type ReviewData = ReturnType<typeof initialData>;
export function initialData() {
  return {
    pendingInvite: "",
    freshAccounts: [] as PersonId[],
    printers,
    groups,
    feed: fixtureFeed,
    lists,
    dailyPlans: {} as Record<string, string[]>,
    connections: printers.flatMap((printer) =>
      [
        { id: "claude", name: "Claude Code", kind: "MCP" },
        { id: "weather", name: "Morning weather", kind: "Token" },
      ].map((agent) => ({ ...agent, fixture: true, printerId: printer.id }) as Connection),
    ),
    approvals: {
      friday: {
        id: "friday",
        printerId: "pip",
        owner: "alex",
        groupId: "friday-friends",
        destinations: groups[0].printerIds,
        document: messageDocument(
          "Saturday market",
          "To Friday Friends",
          "pip",
          "Meet by the bread stall at ten?",
        ),
        deadline: PROTOTYPE_NOW + hour,
      },
    } as Record<string, Approval>,
    chats: {} as Record<string, ChatTurn[]>,
    replies: {} as Record<string, { text: string; image: string; author: PersonId }>,
    profiles: {} as Partial<
      Record<PersonId, { name: string; avatar?: string; passkeys: string[] }>
    >,
    sharedDigests: [] as string[],
    claims: {} as Record<string, PersonId>,
    captures: {} as Record<string, PrintDocument>,
    media: {} as Record<
      string,
      { owner: PersonId; printerId: string; groupId?: string; personId?: PersonId; clips: (string | null)[]; notice?: string }
    >,
    invites: {} as Record<string, { groupId: string; expires: number }>,
  };
}
export function associatedPrinters(all: Printer[], viewer: PersonId, scenario: string) {
  return ["no-printer", "guest"].includes(scenario)
    ? []
    : all.filter((printer) => printer.members.includes(viewer));
}
export function accessibleLists(data: ReviewData, viewer: PersonId, printers: Printer[]) {
  return data.lists.filter((list) =>
    printers.some((printer) => printer.id === list.printerId) &&
    (!list.owner || (list.owner === viewer && !!list.fresh === data.freshAccounts.includes(viewer))),
  );
}
export function hasGroupAccess(group: Group, owned: Printer[]) {
  return owned.some((printer) => group.printerIds.includes(printer.id));
}
const printerClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Chicago",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function quietHoursFor(printer: Printer, scenario: string): QuietRange | null {
  if (printer.quietHours !== undefined) return printer.quietHours;
  return scenario === "quiet" && printer.id === "fig" ? { start: "12:00", end: "18:00" } : null;
}
export function printAvailability(
  printer: Printer,
  scenario: string,
  instant = PROTOTYPE_NOW,
): Pick<Delivery, "state" | "resumeAt"> {
  const range = quietHoursFor(printer, scenario);
  if (range) {
    const time = printerClock.format(instant);
    const quiet =
      range.start < range.end
        ? time >= range.start && time < range.end
        : time >= range.start || time < range.end;
    if (quiet) return { state: "held", resumeAt: range.end };
  }
  return {
    state: scenario === "offline" && printer.id === "lantern" ? "offline" : "queued",
    resumeAt: undefined,
  };
}
export function clockTime(instant: number) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  }).format(instant);
}
export function keepsakeAge(scenario: string) {
  const captureTime =
    PROTOTYPE_NOW -
    (scenario === "expired-keepsake"
      ? 31 * day
      : ["late-keepsake", "signed-in-late"].includes(scenario)
        ? 3 * day
        : hour);
  return PROTOTYPE_NOW - captureTime;
}
