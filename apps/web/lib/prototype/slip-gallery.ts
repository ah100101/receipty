import { fixtureFeed, recipe } from "./fixtures";
import { messageDocument, type PrintDocument } from "./print-document";

function invitation(title: string, audience: string, body: string, href: string, label: string) {
  const document = messageDocument(title, audience, "pip", body);
  document.elements.push({ type: "qr", href, label });
  return document;
}
const strip = fixtureFeed.find((entry) => entry.id === "booth")!.document;
const todo: PrintDocument = {
  title: "Kitchen list",
  audience: "Shared at pip",
  printerId: "pip",
  theme: "list",
  elements: [
    { type: "text", text: "[ ] Pick up sourdough" },
    { type: "tag", text: "Morgan" },
    { type: "text", text: "[x] Soak the beans" },
    { type: "qr", href: "/printers/pip/todo/kitchen", label: "Open live list" },
  ],
};
export const slipGallery: { name: string; document: PrintDocument }[] = [
  {
    name: "Ownership claim",
    document: invitation(
      "Meet your printer",
      "Ownership claim",
      "Return to your usual Wi-Fi, then claim your printer.",
      "/claim/kitchen",
      "Claim printer",
    ),
  },
  {
    name: "Welcome",
    document: messageDocument(
      "Welcome to Printswarm!",
      "Your printer is ready",
      "pip",
      "Your next conversation can go on paper.",
    ),
  },
  {
    name: "Printer member invite",
    document: invitation(
      "Join my printer",
      "To pip",
      "Join the people at this printer.",
      "/printers/pip/member-invites/household",
      "Join pip",
    ),
  },
  {
    name: "Group invite",
    document: invitation(
      "Group invitation",
      "Friday Friends",
      "Add your printer. This invite lasts 60 days.",
      "/group-invites/friday-friends",
      "Join the group",
    ),
  },
  { name: "Group announcement", document: fixtureFeed.find((e) => e.id === "join")!.document },
  {
    name: "Group welcome",
    document: messageDocument(
      "Welcome to Friday Friends, pip!",
      "To pip",
      "pip",
      "You can now send slips to everyone in Friday Friends.",
    ),
  },
  { name: "Group question", document: fixtureFeed.find((e) => e.id === "market")!.document },
  { name: "Addressed slip", document: fixtureFeed.find((e) => e.id === "book")!.document },
  {
    name: "Photo Booth strip",
    document: {
      ...strip,
      title: "For The Sunday Regular",
      audience: "Party strip · Compliment mode",
    },
  },
  { name: "Booth keepsake", document: { ...strip, title: "Booth keepsake" } },
  {
    name: "Reply digest",
    document: {
      ...fixtureFeed.find((e) => e.id === "supper")!.document,
      elements: [
        { type: "heading", text: "Who’s coming to supper?" },
        { type: "text", text: "Jane · I’ll bring the salad." },
        { type: "text", text: "Riley · Save me a seat." },
        { type: "qr", href: "/digest/supper", label: "Open digest" },
      ],
    },
  },
  { name: "To-do list", document: todo },
  { name: "Eve recipe", document: recipe },
];
