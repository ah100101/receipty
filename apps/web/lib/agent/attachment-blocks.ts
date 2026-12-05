export type ContextAttachmentInput =
  | { kind: "note"; id: string; title: string; body: string; scopeLabel: string }
  | {
      kind: "todo";
      id: string;
      name: string;
      scopeLabel: string;
      tasks: { text: string; tag: string; completed: boolean }[];
    };

export type ParsedContextAttachment = {
  kind: "note" | "todo";
  id: string;
  title: string;
  scopeLabel: string;
};

function escapeAttributeValue(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function unescapeAttributeValue(value: string): string {
  return value
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
}

function escapeClosingTag(body: string, tagName: string): string {
  return body.replaceAll(`</${tagName}>`, `<\\/${tagName}>`);
}

export function formatContextAttachmentsText(prompt: string, attachments: readonly ContextAttachmentInput[]): string {
  const blocks = attachments.map((attachment) => {
    if (attachment.kind === "note") {
      const body = escapeClosingTag(attachment.body.trim() || "(empty note)", "attached-note");
      return `<attached-note id="${escapeAttributeValue(attachment.id)}" title="${escapeAttributeValue(attachment.title)}" scope="${escapeAttributeValue(attachment.scopeLabel)}">\n${body}\n</attached-note>`;
    }
    const lines = attachment.tasks.length
      ? attachment.tasks
          .map((task) => `- [${task.completed ? "x" : " "}] ${task.text}${task.tag ? ` #${task.tag}` : ""}`)
          .join("\n")
      : "(empty list)";
    const body = escapeClosingTag(lines, "attached-todo");
    return `<attached-todo id="${escapeAttributeValue(attachment.id)}" title="${escapeAttributeValue(attachment.name)}" scope="${escapeAttributeValue(attachment.scopeLabel)}">\n${body}\n</attached-todo>`;
  });
  const trimmedPrompt = prompt.trim();
  return [...blocks, ...(trimmedPrompt ? [trimmedPrompt] : [])].join("\n\n");
}

const leadingContextBlockPattern =
  /^<attached-(note|todo) id="([^"]+)" title="([^"]*)" scope="([^"]*)">\n[\s\S]*?\n<\/attached-\1>(?:\n\n|$)/;

export function parseAttachedContextText(text: string): {
  attachments: ParsedContextAttachment[];
  promptText: string;
} {
  const attachments: ParsedContextAttachment[] = [];
  let remaining = text;
  while (true) {
    const match = leadingContextBlockPattern.exec(remaining);
    if (!match) break;
    attachments.push({
      kind: match[1] as "note" | "todo",
      id: unescapeAttributeValue(match[2]),
      title: unescapeAttributeValue(match[3]),
      scopeLabel: unescapeAttributeValue(match[4]),
    });
    remaining = remaining.slice(match[0].length);
  }
  return { attachments, promptText: remaining };
}

export function chatTitleSourceFromTurnText(personText: string): string {
  const { attachments, promptText } = parseAttachedContextText(personText);
  if (promptText.trim()) return promptText;
  if (attachments.length) return attachments.map((item) => item.title).join(", ");
  return personText;
}
