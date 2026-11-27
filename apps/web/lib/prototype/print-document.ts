export type PaperElement =
  | { type: "text" | "heading" | "caption" | "tag" | "deadline"; text: string }
  | { type: "photo"; src?: string; description: string }
  | { type: "qr"; href: string; label: string }
  | { type: "divider" }
  | { type: "row" | "stack"; children: PaperElement[] };

export type PrintDocument = {
  title: string;
  audience: string;
  printerId: string;
  theme: "message" | "strip" | "list" | "notice";
  elements: PaperElement[];
};

export function messageDocument(
  title: string,
  audience: string,
  printerId: string,
  body: string,
): PrintDocument {
  return { title, audience, printerId, theme: "message", elements: [{ type: "text", text: body }] };
}
