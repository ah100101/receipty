import { people, recipe, type PersonId, type Printer, type Group } from "./fixtures";
import type { ChatTurn } from "./data";
import { messageDocument, type PrintDocument } from "./print-document";

type AgentReply =
  | { kind: "message"; text: string }
  | { kind: "print"; document: PrintDocument }
  | {
      kind: "share";
      document: PrintDocument;
      group: Group;
      destinations: string[];
      personId?: PersonId;
    };

const recipeBody = recipe.elements.find((element) => element.type === "text");
const noteQuestion = "Who’s the note for, and what would you like it to say?";
const printCommand =
  /^(?:please\s+)?(?:(?:can|could|would) you\s+(?:please\s+)?)?(print|send)\b[\s:,-]*(.*)$/is;

// Scripted turns for the static prototype. Only an explicit action can create a print tool call.
export function respondToAgentMessage(
  text: string,
  context: {
    printer: Printer;
    printers: Printer[];
    groups: Group[];
    viewer: PersonId;
    name: string;
    turns: ChatTurn[];
  },
): AgentReply {
  const { printer, printers, groups, viewer, name, turns } = context;
  const message = (text: string): AgentReply => ({ kind: "message", text });
  const match = text.match(printCommand);
  if (!match) {
    if (turns.at(-1)?.text === noteQuestion) {
      const parts = text.match(/^(?:for |to )?([^:,]{1,40})[:,]\s*(.+)$/is);
      return message(
        parts
          ? "Hi " + parts[1].trim() + ",\n\n" + parts[2].trim() + "\n\n" + name
          : text + "\n\n— " + name,
      );
    }
    if (/^(hi|hello|hey|good (morning|evening))\b/i.test(text))
      return message("Hi " + name + "! What’s on your mind?");
    if (/\b(recipe|tomato|toast|lunch|dinner)\b/i.test(text) && recipeBody && "text" in recipeBody)
      return message("I’d make tomato toast. " + recipeBody.text);
    if (/\b(groups?|friends)\b/i.test(text) && groups.length)
      return message(
        "You share " +
          groups.map((group) => group.name).join(" and ") +
          " with " +
          printer.name +
          ".",
      );
    if (/\b(name|who are you)\b/i.test(text))
      return message("I’m " + printer.name + ", your printer’s agent.");
    if (/\b(thanks|thank you)\b/i.test(text)) return message("You’re welcome.");
    if (/\b(note|draft|write)\b/i.test(text)) return message(noteQuestion);
    if (/\b(help|can you|print)\b/i.test(text))
      return message(
        "We can work on a note, talk through a recipe, or send a slip. Say “print that” when you want a reply on paper.",
      );
    return message(
      "What would you like to do with that? We can talk it through or work on a note together.",
    );
  }
  const [, verb, request] = match;
  const body = request.trim();
  if (!body || body === "?") return message("What would you like to put on the slip?");
  const colon = body.indexOf(":");
  const address = colon < 0 ? body : body.slice(0, colon);
  const groupName = groups.find((group) =>
    address.toLowerCase().includes(group.name.toLowerCase()),
  );
  const personId = (Object.keys(people) as PersonId[]).find(
    (id) => id !== viewer && new RegExp("\\b" + people[id] + "\\b", "i").test(address),
  );
  const send = verb.toLowerCase() === "send";
  if (send || (/\b(?:to|for)\b/i.test(address) && (groupName || personId))) {
    const group =
      groupName ??
      (personId
        ? groups.find((group) =>
            printers.some((p) => group.printerIds.includes(p.id) && p.members.includes(personId)),
          )
        : /\b(?:everyone|the group)\b/i.test(address) && groups.length === 1
          ? groups[0]
          : undefined);
    const destinations = group?.printerIds.filter(
      (id) => !personId || printers.find((p) => p.id === id)?.members.includes(personId),
    );
    if (!group || !destinations?.length)
      return message("Which connected person or group should receive the slip?");
    if (colon < 0 || !body.slice(colon + 1).trim())
      return message(
        "What should the slip say? Try “Send " +
          (personId ? people[personId] : group.name) +
          ": Lunch at noon.”",
      );
    const document = messageDocument(
      personId ? "For " + people[personId] + " · From " + name : "From " + name,
      "To " + (personId ? people[personId] : group.name),
      printer.id,
      body.slice(colon + 1).trim(),
    );
    return { kind: "share", document, group, destinations, personId };
  }
  if (
    /^(?:(?:that|this)(?: (?:reply|recipe|note|slip))?|it|the last (?:reply|slip))[.!?]?$/i.test(
      body,
    )
  ) {
    const previous = turns.findLast((turn) => turn.role === "assistant");
    if (previous?.document) return { kind: "print", document: previous.document };
    if (!previous?.text || previous.approvalId)
      return message("Which words would you like on the slip?");
    return {
      kind: "print",
      document: messageDocument("From " + name, "To " + printer.name, printer.id, previous.text),
    };
  }
  const document = /^\s*(?:an? |the )?(?:(?:tomato toast|lunch|dinner) )?recipe[.!?]?$/i.test(body)
    ? { ...recipe, printerId: printer.id, audience: "From " + printer.name + "’s kitchen" }
    : messageDocument("From " + name, "To " + printer.name, printer.id, body);
  return { kind: "print", document };
}
