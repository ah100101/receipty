import { z } from "zod";
import { printerIcons } from "./printer-identity.ts";

// The catalog of everything a slip can hold: the one JSON shape every client sends. REST validation,
// the MCP tool, the agent's print tools, the published JSON Schema and the TypeScript types all come
// from the schemas in this file, and their descriptions are what agents read about each element.
// A document that matches the catalog prints. The renderer checks the two things a schema cannot,
// the slip's length and characters the printer's font lacks, and refuses with what to change.

export const printDocumentLimits = {
  maximumElementCount: 64,
  maximumCharactersPerText: 2000,
  maximumCharactersPerDocument: 4000,
  maximumCharactersPerQrLink: 512,
  maximumChildrenPerGroup: 8,
  maximumCharactersPerHiddenMessage: 4000,
  maximumCharactersPerEmphasis: 40,
  maximumItemsPerList: 40,
  maximumRowsPerTable: 30,
  maximumImagesPerDocument: 4,
  maximumCharactersPerImageAlt: 200,
} as const;

const printedText = z
  .string()
  .min(1)
  .max(printDocumentLimits.maximumCharactersPerText)
  .describe("Text to print. Line breaks are kept.");

const align = z
  .enum(["left", "center"])
  .optional()
  .describe("left (the default) or center.");

const headingElementSchema = z
  .strictObject({
    type: z.literal("heading"),
    text: printedText,
    style: z
      .enum(["plain", "boxed", "inverted"])
      .optional()
      .describe("plain (the default): large and bold. boxed: inside a black frame. inverted: white on a black band."),
    align,
  })
  .describe("A title.");

const textElementSchema = z
  .strictObject({
    type: z.literal("text"),
    text: printedText,
    style: z
      .enum(["plain", "boxed", "ruled"])
      .optional()
      .describe("plain (the default): body copy. boxed: a note inside a frame. ruled: a note with a thick rule down its left side."),
    align,
  })
  .describe("Body copy, or a note set apart with a style.");

const captionElementSchema = z.strictObject({ type: z.literal("caption"), text: printedText, align }).describe("Small text.");

const tagElementSchema = z
  .strictObject({ type: z.literal("tag"), text: printedText, align })
  .describe("A small boxed label, such as a category.");

const emphasisElementSchema = z
  .strictObject({
    type: z.literal("emphasis"),
    text: z.string().min(1).max(printDocumentLimits.maximumCharactersPerEmphasis),
    size: z.enum(["medium", "large", "huge"]).describe("medium is twice body size, large three times, huge four."),
    align,
  })
  .describe("One big number or word, such as a score, a price or a countdown.");

const listItem = z.union([
  printedText,
  z.strictObject({
    text: printedText,
    done: z.boolean().describe("For a checkbox list: true prints [x], false prints [ ]."),
  }),
]);

const listElementSchema = z
  .strictObject({
    type: z.literal("list"),
    style: z.enum(["bullet", "numbered", "checkbox"]).describe("bullet: • items. numbered: 1. 2. 3. checkbox: [ ] items to tick off."),
    items: z
      .array(listItem)
      .min(1)
      .max(printDocumentLimits.maximumItemsPerList)
      .describe("Each item is its text, or { text, done } to print a checkbox item as done."),
  })
  .describe("A list, one item per line.");

const tableElementSchema = z
  .strictObject({
    type: z.literal("table"),
    rows: z
      .array(z.strictObject({ label: printedText, value: printedText }))
      .min(1)
      .max(printDocumentLimits.maximumRowsPerTable),
  })
  .describe("Labels on the left and their values on the right, such as a score card, a recipe's amounts or a receipt.");

const dateElementSchema = z
  .strictObject({
    type: z.literal("date"),
    date: z.iso.date().describe("The day to stamp, as YYYY-MM-DD."),
    align,
  })
  .describe("A rubber-stamp date, such as THU 3 DEC 2026.");

const iconElementSchema = z
  .strictObject({
    type: z.literal("icon"),
    icon: z.enum(printerIcons).describe("One of Receipty's pixel icons, the same ones printers wear."),
    align,
  })
  .describe("A pixel icon in black.");

const qrElementSchema = z
  .strictObject({
    type: z.literal("qr"),
    href: z
      .url({ protocol: /^https?$/ })
      .max(printDocumentLimits.maximumCharactersPerQrLink)
      .describe("The http or https link the QR code opens."),
    label: printedText.describe("Printed beside the code so people know what it opens."),
    align,
  })
  .describe("A QR code for a link. Centred, its label goes underneath.");

const hiddenElementSchema = z
  .strictObject({
    type: z.literal("hidden"),
    label: printedText.describe("Printed beside the code, such as “Scan for the answer”."),
    message: z
      .string()
      .min(1)
      .max(printDocumentLimits.maximumCharactersPerHiddenMessage)
      .describe("Never printed. The code opens a page that shows it to the printer's members once they sign in."),
    align,
  })
  .describe("A QR code that opens a hidden message, such as a puzzle's answer.");

const dividerElementSchema = z
  .strictObject({
    type: z.literal("divider"),
    style: z.enum(["dashed", "solid", "double"]).optional().describe("dashed (the default), solid or double."),
  })
  .describe("A rule across the slip, between sections.");

const singleElementSchemas = [
  headingElementSchema,
  textElementSchema,
  captionElementSchema,
  tagElementSchema,
  emphasisElementSchema,
  listElementSchema,
  tableElementSchema,
  dateElementSchema,
  iconElementSchema,
  qrElementSchema,
  hiddenElementSchema,
  dividerElementSchema,
] as const;

const groupElementSchema = z
  .strictObject({
    type: z.enum(["row", "stack"]),
    children: z
      .array(z.discriminatedUnion("type", singleElementSchemas))
      .min(1)
      .max(printDocumentLimits.maximumChildrenPerGroup),
  })
  .describe("row: children side by side, spread across the paper. stack: children close together.");

const imageElementSchema = z
  .strictObject({
    type: z.literal("image"),
    mediaId: z.uuid().describe("The media ID of a stored image or photo."),
    alt: z
      .string()
      .trim()
      .min(1)
      .max(printDocumentLimits.maximumCharactersPerImageAlt)
      .describe("Short description of the image."),
  })
  .describe("An image printed across the slip in black and white.");

const agentImageElementSchema = z
  .strictObject({
    type: z.literal("image"),
    path: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe("Path to a PNG, JPEG, or WebP image file in /workspace."),
    mediaId: z
      .uuid()
      .optional()
      .describe("The mediaId of an already-stored image or photo (for example from get_print_job)."),
    alt: z
      .string()
      .trim()
      .min(1)
      .max(printDocumentLimits.maximumCharactersPerImageAlt)
      .describe("Short description of the image."),
  })
  .describe(
    "An image printed across the slip in black and white. Provide either path (a PNG, JPEG, or WebP file in /workspace) or mediaId.",
  );

const uploadedImageElementSchema = z
  .strictObject({
    type: z.literal("image"),
    uploadIndex: z.number().int().min(0).max(printDocumentLimits.maximumImagesPerDocument - 1).optional(),
    mediaId: z.uuid().optional(),
    alt: z.string().trim().min(1).max(printDocumentLimits.maximumCharactersPerImageAlt),
  });

export const printElementSchema = z.discriminatedUnion("type", [
  ...singleElementSchemas,
  groupElementSchema,
  imageElementSchema,
]);
export type ImageElement = z.infer<typeof imageElementSchema>;
type CatalogElement = z.infer<typeof printElementSchema>;
export type ListItem = z.infer<typeof listItem>;

/** The words an element puts on paper, so they can be counted and checked against the slip font. */
export function printedTextsOf(
  element: CatalogElement | PhotoElement | { type: "image" },
): string[] {
  switch (element.type) {
    case "row":
    case "stack":
      return element.children.flatMap(printedTextsOf);
    case "list":
      return element.items.map((item) => (typeof item === "string" ? item : item.text));
    case "table":
      return element.rows.flatMap((row) => [row.label, row.value]);
    case "qr":
    case "hidden":
      return [element.label];
    case "date":
    case "icon":
    case "divider":
    case "photo":
    case "image":
      return [];
    default:
      return [element.text];
  }
}

/** Whether a slip prints a code to its own page, for a hidden message or a full-size photo. */
export function linksToItsPage(elements: readonly PrintElement[]): boolean {
  return elements.some(
    (element) =>
      element.type === "hidden" ||
      (element.type === "photo" && Boolean(element.fullSizeLink)) ||
      ((element.type === "row" || element.type === "stack") && linksToItsPage(element.children)),
  );
}

const weekdays = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** A date element's day as the stamp reads it, such as THU 3 DEC 2026. The day has no time zone. */
export function stampedDate(isoDate: string): string {
  const day = new Date(isoDate + "T00:00:00Z");
  return `${weekdays[day.getUTCDay()]} ${day.getUTCDate()} ${months[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

function elementCount(elements: readonly { type: string }[]): number {
  return elements.reduce(
    (count, element) =>
      count + 1 + ("children" in element && Array.isArray(element.children) ? element.children.length : 0),
    0,
  );
}

function imageCount(elements: readonly { type: string }[]): number {
  return elements.reduce((count, element) => count + (element.type === "image" ? 1 : 0), 0);
}

function withDocumentLimits<ElementSchema extends z.ZodType<{ type: string }>>(elementSchema: ElementSchema) {
  return z
    .strictObject({
      version: z.literal(1),
      theme: z.literal("message").describe("The visual style of the slip."),
      elements: z.array(elementSchema).min(1).max(printDocumentLimits.maximumElementCount),
    })
    .refine((document) => elementCount(document.elements) <= printDocumentLimits.maximumElementCount, {
      path: ["elements"],
      error: `A document holds at most ${printDocumentLimits.maximumElementCount} elements, counting children.`,
    })
    .refine((document) => imageCount(document.elements) <= printDocumentLimits.maximumImagesPerDocument, {
      path: ["elements"],
      error: `A document holds at most ${printDocumentLimits.maximumImagesPerDocument} images.`,
    })
    .refine(
      (document) =>
        document.elements
          .flatMap((element) => printedTextsOf(element as CatalogElement | PhotoElement | { type: "image" }))
          .reduce((total, text) => total + text.length, 0) <= printDocumentLimits.maximumCharactersPerDocument,
      {
        path: ["elements"],
        error: `A document prints at most ${printDocumentLimits.maximumCharactersPerDocument} characters in total.`,
      },
    );
}

export const printDocumentSchema = withDocumentLimits(printElementSchema);

/** Slip schema for the built-in agent, where an `image` element can point to a `/workspace` file path or a stored `mediaId`. */
export const agentPrintDocumentSchema = withDocumentLimits(
  z.discriminatedUnion("type", [...singleElementSchemas, groupElementSchema, agentImageElementSchema]),
).refine(
  (document) =>
    document.elements.every(
      (element) => element.type !== "image" || Boolean(element.path) !== Boolean(element.mediaId),
    ),
  {
    path: ["elements"],
    error: "Each image element must provide either path (a file in /workspace) or mediaId, not both.",
  },
);
export type AgentPrintDocument = z.infer<typeof agentPrintDocumentSchema>;

/** Internal wire schema between Eve and the web service when uploading inline sandbox images with a slip. */
export const uploadedPrintDocumentSchema = withDocumentLimits(
  z.discriminatedUnion("type", [...singleElementSchemas, groupElementSchema, uploadedImageElementSchema]),
).refine(
  (document) =>
    document.elements.every(
      (element) =>
        element.type !== "image" ||
        (element.uploadIndex !== undefined) !== (element.mediaId !== undefined),
    ),
  {
    path: ["elements"],
    error: "Each image element must specify either uploadIndex or mediaId, not both.",
  },
);
export type UploadedPrintDocument = z.infer<typeof uploadedPrintDocumentSchema>;

/**
 * A photo the app stored, which prints dithered across the slip. Only documents the app composes
 * carry `photo` elements (with clips or full-size download links). Callers use `type: "image"` instead.
 */
export type PhotoElement = {
  type: "photo";
  mediaId: string;
  description: string;
  /** A short silent clip of the moment, played on screen. Paper shows the photo. */
  clipMediaId?: string;
  /** Prints a code under the photo to the slip's page, where its full-size original downloads for 30 days. */
  fullSizeLink?: true;
};
export type PrintElement = CatalogElement | PhotoElement;
/**
 * A document as the app keeps it. Only the app composes the `strip` theme, for a booth strip, whose
 * square photos the feed shows square. Paper prints both themes alike.
 */
export type PrintDocument = Omit<z.infer<typeof printDocumentSchema>, "elements" | "theme"> & {
  theme: "message" | "strip";
  elements: PrintElement[];
};
