import { messageDocument, type PrintDocument } from "./print-document";

export const PROTOTYPE_NOW = Date.parse("2026-11-26T18:05:00Z");
export const monthlyAllowanceCents = 500;
export const hour = 3_600_000;
export const day = 24 * hour;
export const people = {
  alex: "Alex",
  morgan: "Morgan",
  jo: "Jo",
  sam: "Sam",
  jane: "Jane",
  riley: "Riley",
} as const;
export type PersonId = keyof typeof people;
export type QuietRange = { start: string; end: string };
export type Printer = {
  id: string;
  name: string;
  color: string;
  icon: string;
  members: PersonId[];
  voice: string;
  quietHours?: QuietRange | null;
  monthlyUsageCents?: number;
};
export const printers: Printer[] = [
  {
    id: "pip",
    name: "pip",
    monthlyUsageCents: 125,
    color: "blue",
    icon: "pip",
    members: ["alex", "morgan"],
    voice: "Thoughtful, with a soft spot for recipes.",
  },
  {
    id: "biscuit",
    name: "biscuit",
    color: "amber",
    icon: "biscuit",
    members: ["jo", "sam"],
    voice: "A generous kitchen companion.",
  },
  {
    id: "lantern",
    name: "lantern",
    color: "green",
    icon: "lantern",
    members: ["jane", "morgan"],
    voice: "Warm and curious.",
  },
  {
    id: "fig",
    name: "fig",
    color: "violet",
    icon: "fig",
    members: ["riley"],
    voice: "Quietly observant.",
  },
  {
    id: "folio",
    name: "folio",
    color: "teal",
    icon: "folio",
    members: [],
    voice: "",
  },
  { id: "leaf", name: "leaf", color: "olive", icon: "leaf", members: [], voice: "" },
];
export type Group = { id: string; name: string; printerIds: string[]; image?: string };
export const groups: Group[] = [
  {
    id: "friday-friends",
    name: "Friday Friends",
    printerIds: ["pip", "biscuit", "lantern", "fig"],
  },
  { id: "book-club", name: "Book club", printerIds: ["pip", "folio", "leaf"] },
];
export type DeliveryState = "queued" | "held" | "offline" | "printed" | "failed" | "expired";
export type Delivery = {
  printerId: string;
  state: DeliveryState;
  printedAt?: number;
  resumeAt?: string;
  documents?: PrintDocument[];
  copies?: number;
};
export type FeedEntry = {
  id: string;
  groupId?: string;
  author: PersonId;
  document: PrintDocument;
  deliveries: Delivery[];
  created: number;
  action: string;
  personId?: PersonId;
  subset?: boolean;
  deadline?: number;
  eligible?: PersonId[];
  eligibleAccounts?: string[];
  event?: string;
  privateAccount?: string;
  privateOwner?: PersonId;
};
const friday = groups[0];
const question = messageDocument(
  "From Jane",
  "To Friday Friends",
  "lantern",
  "Saturday market? I’m going early for bread. What should I pick up for you?",
);
question.elements.push(
  { type: "deadline", text: "Replies until 4:00 PM" },
  { type: "qr", href: "/reply/market", label: "Scan to reply" },
);
const addressed = messageDocument(
  "For Morgan · From Jane",
  "To pip and lantern",
  "lantern",
  "I found the book you were looking for. Shall I bring it on Saturday?",
);
addressed.elements.push(
  { type: "deadline", text: "Replies until 4:00 PM" },
  { type: "qr", href: "/reply/book", label: "Scan to reply" },
);
const booth: PrintDocument = {
  title: "Photo Booth",
  audience: "Compliment mode",
  printerId: "biscuit",
  theme: "strip",
  elements: [1, 2, 3].map((shot) => ({ type: "photo", src: "/booth/lemons-" + shot + ".webp", description: "Kitchen still life, pose " + shot })),
};
booth.elements.push(
  { type: "caption", text: "Three frames from our kitchen table." },
  { type: "qr", href: "/keepsake/kitchen", label: "Keep the photos" },
);
export const recipe = messageDocument(
  "Sunday tomato toast",
  "From pip’s kitchen",
  "pip",
  "Rub warm toast with garlic. Add chopped tomatoes, olive oil and a pinch of salt.",
);
recipe.elements.push({
  type: "qr",
  href: "https://www.bbcgoodfood.com/recipes/tomato-bruschetta",
  label: "Recipe source",
});
export const fixtureFeed: FeedEntry[] = [
  {
    id: "market",
    groupId: friday.id,
    author: "jane",
    document: question,
    created: PROTOTYPE_NOW - 5 * 60_000,
    action: "asked the group",
    deadline: PROTOTYPE_NOW + 235 * 60_000,
    eligible: Object.keys(people) as PersonId[],
    deliveries: friday.printerIds.map((printerId, i) => ({
      printerId,
      state: i === 3 ? "held" : "printed",
      resumeAt: i === 3 ? "18:00" : undefined,
    })),
  },
  {
    id: "booth",
    groupId: friday.id,
    author: "jo",
    document: booth,
    created: PROTOTYPE_NOW - day,
    action: "printed a booth strip",
    deliveries: [{ printerId: "biscuit", state: "printed" }],
  },
  {
    id: "book",
    groupId: friday.id,
    author: "jane",
    document: addressed,
    created: PROTOTYPE_NOW - 2 * day,
    action: "sent a slip to Morgan",
    personId: "morgan",
    deadline: PROTOTYPE_NOW + 235 * 60_000,
    eligible: ["morgan"],
    deliveries: ["pip", "lantern"].map((printerId) => ({ printerId, state: "printed" })),
  },
  {
    id: "join",
    groupId: friday.id,
    author: "alex",
    document: messageDocument(
      "pip joined Friday Friends",
      "To Friday Friends",
      "pip",
      "Alex and Morgan can now send slips here.",
    ),
    event: "pip joined Friday Friends",
    created: PROTOTYPE_NOW - 3 * day,
    action: "joined",
    deliveries: [],
  },
  {
    id: "supper",
    groupId: friday.id,
    author: "sam",
    document: messageDocument(
      "Supper together",
      "Replies from Friday Friends",
      "biscuit",
      "Jane · I’ll bring the salad.\nRiley · Save me a seat.",
    ),
    created: PROTOTYPE_NOW - 4 * day,
    action: "shared a reply digest",
    deliveries: [{ printerId: "pip", state: "printed" }],
  },
  {
    id: "closed",
    groupId: friday.id,
    author: "riley",
    document: messageDocument(
      "A spare ticket",
      "To Friday Friends",
      "fig",
      "Anyone free for a matinee?",
    ),
    deadline: PROTOTYPE_NOW - day,
    eligible: ["riley", "jo", "sam", "jane"],
    created: PROTOTYPE_NOW - 6 * day,
    action: "asked the group",
    deliveries: [{ printerId: "fig", state: "expired" }],
  },
];
export type TodoList = {
  fresh?: boolean;
  id: string;
  name: string;
  printerId: string;
  owner?: PersonId;
  tasks: { id: string; text: string; done: boolean; tag: string }[];
};
export const lists: TodoList[] = printers.flatMap((printer) => [
  {
    id: "kitchen",
    name: "Kitchen list",
    printerId: printer.id,
    tasks: [
      { id: "bread", text: "Pick up sourdough", done: false, tag: "Morgan" },
      { id: "beans", text: "Soak the beans", done: true, tag: "Supper" },
    ],
  },
  ...printer.members.map((owner) => ({
    id: "personal-" + owner,
    name: "My errands",
    printerId: printer.id,
    owner,
    tasks: [{ id: "book", text: "Return the library book", done: false, tag: "Town" }],
  })),
]);
export const reviewScenarios = {
  normal: "Everyday",
  "lost-phone": "New account after a lost phone",
  "signed-in-late": "Signed in after 48 hours",
  quiet: "Fig in quiet hours",
  offline: "Lantern offline",
  budget: "Eve budget used up",
  "invite-expired": "Invite expired",
  "claim-expired": "Claim expired",
  stale: "Stale check-in",
  empty: "Fresh printer",
  claimed: "Already claimed",
  guest: "Signed out",
  "no-printer": "No printer yet",
  "approval-expired": "Approval expired",
  "lost-access": "Requester lost access",
  "approved-elsewhere": "Approved by Morgan",
  "already-replied": "Already replied",
  "late-keepsake": "Keepsake after 48 hours",
  "expired-keepsake": "Keepsake after 30 days",
} as const;
