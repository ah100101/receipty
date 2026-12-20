import { z } from "zod";
import { printerIconPaths, printerIcons } from "./printer-identity.ts";

// The catalog of everything a slip can hold: the one JSON shape every client sends. REST validation,
// the MCP tool, the agent's print tools, the published JSON Schema and the TypeScript types all come
// from the schemas in this file, and their descriptions are what agents read about each element.
// A document that matches the catalog prints. The renderer checks the two things a schema cannot,
// the slip's length and characters the printer's font lacks, and refuses with what to change.

export const printDocumentLimits = {
  maximumElementCount: 128,
  maximumCharactersPerText: 4000,
  maximumCharactersPerDocument: 8000,
  maximumCharactersPerQrLink: 512,
  maximumChildrenPerGroup: 16,
  maximumCharactersPerHiddenMessage: 12000,
  maximumCharactersPerEmphasis: 80,
  maximumItemsPerList: 100,
  maximumRowsPerTable: 60,
  maximumCharactersPerImageAlt: 500,
  maximumAgentImageBytes: 3_000_000,
  maximumAgentUploadTotalBytes: 3_200_000,
} as const;

export const idempotencyKeyPattern = /^[\x21-\x7e]{1,255}$/;
export const idempotencyKeySchema = z.string().regex(idempotencyKeyPattern);

export const printJobStateSchema = z
  .enum(["pending", "sending", "usb_accepted", "expired", "canceled"])
  .describe(
    "pending: waiting for the printer. sending: the printer is downloading it. usb_accepted: the printer took " +
      "the bytes, and paper can still come out a moment later. expired: the printer never collected it. canceled: stopped.",
  );
export type PrintJobState = z.infer<typeof printJobStateSchema>;

const extraSlipIconPaths = {
  star: "M3 0h2v2H3zM0 2h8v1H0zM1 3h6v1H1zM2 4h4v1H2zM1 5h2v1H1zM5 5h2v1H5zM0 6h2v1H0zM6 6h2v1H6z",
  heart: "M1 1h2v1H1zM5 1h2v1H5zM0 2h8v2H0zM1 4h6v1H1zM2 5h4v1H2zM3 6h2v1H3z",
  sun: "M3 0h1v1H3zM1 1h1v1H1zM5 1h1v1H5zM2 2h3v3H2zM0 3h1v1H0zM6 3h1v1H6zM1 5h1v1H1zM5 5h1v1H5zM3 6h1v1H3z",
  moon: "M2 0h4v1H2zM1 1h3v1H1zM0 2h3v3H0zM1 5h3v1H1zM2 6h4v1H2z",
  cloud: "M2 2h3v1H2zM1 3h6v1H1zM0 4h8v2H0zM1 6h6v1H1z",
  rain: "M2 0h3v1H2zM1 1h6v1H1zM0 2h8v1H0zM1 3h6v1H1zM1 5h1v1H1zM3 5h1v1H3zM5 5h1v1H5zM0 6h1v1H0zM2 6h1v1H2zM4 6h1v1H4z",
  coffee: "M2 0h1v1H2zM4 0h1v1H4zM1 1h1v1H1zM3 1h1v1H3zM0 2h7v1H0zM0 3h6v2H0zM7 3h1v2H7zM0 5h7v1H0zM1 6h4v1H1zM0 7h8v1H0z",
  utensils: "M0 0h1v2H0zM2 0h1v2H2zM0 2h3v1H0zM1 3h1v5H1zM5 0h2v1H5zM4 1h3v3H4zM5 4h2v4H5z",
  music: "M3 0h5v2H3zM3 2h1v4H3zM7 2h1v3H7zM1 6h3v1H1zM2 5h2v1H2zM2 7h2v1H2zM6 4h2v1H6zM5 5h3v1H5zM5 6h2v1H5z",
  sparkle: "M3 0h1v2H3zM2 2h3v1H2zM0 3h7v1H0zM2 4h3v1H2zM3 5h1v2H3z",
  check: "M6 1h2v1H6zM5 2h2v1H5zM4 3h2v1H4zM0 4h2v1H0zM3 4h2v1H3zM1 5h3v1H1zM2 6h1v1H2z",
  warning: "M3 0h2v1H3zM2 1h4v1H2zM1 2h2v2H1zM5 2h2v2H5zM0 4h8v1H0zM0 5h3v1H0zM5 5h3v1H5zM0 6h8v1H0z",
  trophy: "M1 0h6v1H1zM0 1h8v1H0zM0 2h1v1H0zM2 2h4v1H2zM7 2h1v1H7zM1 3h6v1H1zM2 4h4v1H2zM3 5h2v2H3zM2 7h4v1H2z",
  flame: "M3 0h1v1H3zM3 1h2v1H3zM2 2h3v1H2zM1 3h5v1H1zM1 4h2v1H1zM4 4h2v1H4zM0 5h2v1H0zM4 5h3v1H4zM1 6h5v1H1zM2 7h3v1H2z",
  clock: "M2 0h4v1H2zM1 1h1v1H1zM6 1h1v1H6zM0 2h1v4H0zM7 2h1v4H7zM3 2h1v2H3zM3 4h3v1H3zM1 6h1v1H1zM6 6h1v1H6zM2 7h4v1H2z",
  pin: "M2 0h4v1H2zM1 1h6v1H1zM1 2h2v1H1zM5 2h2v1H5zM1 3h6v1H1zM2 4h4v2H2zM3 6h2v2H3z",
  gift: "M1 0h2v1H1zM5 0h2v1H5zM2 1h4v1H2zM0 2h8v1H0zM0 3h1v1H0zM3 3h2v1H3zM7 3h1v1H7zM0 4h8v1H0zM0 5h1v2H0zM3 5h2v2H3zM7 5h1v2H7zM0 7h8v1H0z",
  bolt: "M4 0h3v1H4zM3 1h3v1H3zM2 2h3v1H2zM1 3h6v1H1zM4 4h3v1H4zM3 5h3v1H3zM2 6h3v1H2zM1 7h2v1H1z",
  skull: "M2 0h4v1H2zM1 1h6v1H1zM0 2h8v1H0zM0 3h1v1H0zM3 3h2v1H3zM7 3h1v1H7zM0 4h8v1H0zM1 5h6v1H1zM1 6h1v1H1zM3 6h2v1H3zM6 6h1v1H6zM1 7h6v1H1z",
  smile: "M2 0h4v1H2zM1 1h1v1H1zM6 1h1v1H6zM0 2h1v4H0zM7 2h1v4H7zM2 2h1v1H2zM5 2h1v1H5zM2 4h1v1H2zM5 4h1v1H5zM3 5h2v1H3zM1 6h1v1H1zM6 6h1v1H6zM2 7h4v1H2z",
} as const;

export const slipIconPaths = { ...printerIconPaths, ...extraSlipIconPaths } as const;
export type SlipIcon = keyof typeof slipIconPaths;
export const slipIcons = [...printerIcons, ...(Object.keys(extraSlipIconPaths) as (keyof typeof extraSlipIconPaths)[])] as [
  SlipIcon,
  ...SlipIcon[],
];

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
      .enum(["plain", "boxed", "inverted", "banner", "underlined", "ribbon"])
      .optional()
      .describe(
        "plain (the default): bold title. boxed: black frame. inverted: white on black band. banner: flanked by double rules. underlined: thick underline bar. ribbon: inverted band with inner keyline border.",
      ),
    size: z
      .enum(["small", "medium", "large"])
      .optional()
      .describe("small: subheading. medium (the default): section title. large: poster headline."),
    align,
  })
  .describe("A title or subheading.");

const textElementSchema = z
  .strictObject({
    type: z.literal("text"),
    text: printedText,
    style: z
      .enum(["plain", "boxed", "ruled", "inverted", "quote", "dashed", "double"])
      .optional()
      .describe(
        "plain (the default): body copy. boxed: solid frame. ruled: thick left rule. inverted: white on black callout. quote: editorial pull-quote. dashed: tear-out/coupon frame. double: vintage double-bordered plaque.",
      ),
    align,
  })
  .describe("Body copy, or a note set apart with a style.");

const captionElementSchema = z.strictObject({ type: z.literal("caption"), text: printedText, align }).describe("Small text.");

const tagElementSchema = z
  .strictObject({
    type: z.literal("tag"),
    text: printedText,
    style: z
      .enum(["outline", "solid", "dashed"])
      .optional()
      .describe("outline (the default): boxed label. solid: white on black badge. dashed: stamp/coupon label."),
    align,
  })
  .describe("A compact label or badge, such as a category or verdict.");

const emphasisElementSchema = z
  .strictObject({
    type: z.literal("emphasis"),
    text: z.string().min(1).max(printDocumentLimits.maximumCharactersPerEmphasis),
    size: z.enum(["medium", "large", "huge"]).describe("medium is twice body size, large three times, huge four."),
    style: z
      .enum(["plain", "boxed", "inverted"])
      .optional()
      .describe("plain (the default), boxed (framed), or inverted (white on black)."),
    align,
  })
  .describe("One big number, stat, or word, such as a score, a price, a verdict, or a countdown.");

const listItem = z.union([
  printedText,
  z.strictObject({
    text: printedText,
    done: z.boolean().describe("For a checkbox list: true prints a checked box, false prints an empty box."),
  }),
]);

const listElementSchema = z
  .strictObject({
    type: z.literal("list"),
    style: z.enum(["bullet", "numbered", "checkbox"]).describe("bullet: • items. numbered: 1. 2. 3. checkbox: square boxes to tick off."),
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
    style: z
      .enum(["plain", "dotted", "ruled", "boxed"])
      .optional()
      .describe(
        "plain (the default): clean two-column layout. dotted: receipt/menu dot leaders. ruled: thin divider between rows. boxed: framed receipt grid.",
      ),
    rows: z
      .array(z.strictObject({ label: printedText, value: printedText }))
      .min(1)
      .max(printDocumentLimits.maximumRowsPerTable),
  })
  .describe("Labels on the left and their values on the right, such as a score card, a menu, a recipe's amounts, or a receipt.");

const dateElementSchema = z
  .strictObject({
    type: z.literal("date"),
    date: z.iso.date().describe("The day to stamp, as YYYY-MM-DD."),
    style: z
      .enum(["stamp", "inverted", "plain"])
      .optional()
      .describe("stamp (the default): boxed stamp. inverted: white on black badge. plain: minimal typographic date."),
    align,
  })
  .describe("A formatted date, such as THU 3 DEC 2026.");

const iconElementSchema = z
  .strictObject({
    type: z.literal("icon"),
    icon: z.enum(slipIcons).describe("A crisp 8×8 pixel icon in black."),
    size: z
      .enum(["small", "medium", "large"])
      .optional()
      .describe("small (48 dots), medium (96 dots, the default), or large (136 dots)."),
    align,
  })
  .describe("A pixel icon in black.");

const meterElementSchema = z
  .strictObject({
    type: z.literal("meter"),
    label: printedText.optional().describe("Optional label shown above the meter."),
    value: z.number().min(0).describe("Filled amount, between 0 and max."),
    max: z.number().positive().max(1000).describe("Maximum scale value, such as 5, 10, or 100."),
    style: z
      .enum(["bar", "blocks", "stars"])
      .optional()
      .describe("bar (the default): progress bar. blocks: segmented gauge. stars: crisp star rating."),
    valueLabel: printedText.optional().describe("Optional short label beside the meter, such as '4/5' or '72%'."),
  })
  .describe("A visual progress bar, segmented block gauge, or star rating.");

const spacerElementSchema = z
  .strictObject({
    type: z.literal("spacer"),
    size: z
      .enum(["small", "medium", "large"])
      .optional()
      .describe("small (12 dots), medium (28 dots, the default), or large (52 dots)."),
  })
  .describe("Vertical whitespace between sections.");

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
    style: z
      .enum(["dashed", "solid", "double", "thick", "dotted", "stars", "wave", "checker"])
      .optional()
      .describe(
        "dashed (the default), solid, double, thick (heavy bar), dotted, stars (centered * * *), wave (zigzag tear line), or checker (1-bit pattern bar).",
      ),
  })
  .describe("A decorative rule or section break across the receipt.");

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
  meterElementSchema,
  spacerElementSchema,
  qrElementSchema,
  hiddenElementSchema,
  dividerElementSchema,
] as const;

const groupElementSchema = z
  .strictObject({
    type: z.enum(["row", "stack"]),
    style: z
      .enum(["plain", "boxed", "dashed", "double", "ruled"])
      .optional()
      .describe(
        "plain (the default): unstyled group. boxed: solid card frame. dashed: coupon/tear-out card. double: vintage framed card. ruled: thick left accent rule.",
      ),
    children: z
      .array(z.discriminatedUnion("type", singleElementSchemas))
      .min(1)
      .max(printDocumentLimits.maximumChildrenPerGroup),
  })
  .describe("row: children side by side across the paper. stack: children grouped closely together, optionally framed as a card.");

export const imageRenderingSchema = z
  .enum(["auto", "line-art", "photo", "pixel"])
  .optional()
  .describe(
    "auto (the default): crisp threshold for pure black-and-white art, continuous thermal dithering for shaded graphics. " +
      "line-art: crisp 1-bit threshold. photo: thermal-calibrated photo pipeline. " +
      "pixel: strict 1:1 native dot pass-through without resizing (at most 544 dots wide unframed or 516 framed).",
  );
export type ImageRendering = Exclude<z.infer<typeof imageRenderingSchema>, undefined>;

export function canonicalImageRendering(rendering?: ImageRendering): Exclude<ImageRendering, "auto"> | undefined {
  return rendering && rendering !== "auto" ? rendering : undefined;
}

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
    rendering: imageRenderingSchema,
  })
  .describe("An image printed across the receipt in black and white.");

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
    rendering: imageRenderingSchema,
  })
  .describe(
    "An image printed across the receipt in black and white. Provide either path (a PNG, JPEG, or WebP file in /workspace) or mediaId.",
  );

const uploadedImageElementSchema = z.strictObject({
  type: z.literal("image"),
  uploadIndex: z.number().int().min(0).optional(),
  mediaId: z.uuid().optional(),
  alt: z.string().trim().min(1).max(printDocumentLimits.maximumCharactersPerImageAlt),
  rendering: imageRenderingSchema,
});

export const slipFrameSchema = z
  .enum(["none", "solid", "double", "ticket", "corner-marks"])
  .optional()
  .describe(
    "Optional outer border around the receipt: none (default), solid (poster frame), double (certificate/menu border), ticket (notched stub style), or corner-marks (editorial crop brackets).",
  );
export type SlipFrame = Exclude<z.infer<typeof slipFrameSchema>, undefined>;

export const printElementSchema = z.discriminatedUnion("type", [
  ...singleElementSchemas,
  groupElementSchema,
  imageElementSchema,
]);
export type ImageElement = z.infer<typeof imageElementSchema>;
type CatalogElement = z.infer<typeof printElementSchema>;

/** The words an element puts on paper, so they can be counted and checked against the slip font. */
export function printedTextsOf(element: CatalogElement | PhotoElement | { type: "image" }): string[] {
  switch (element.type) {
    case "row":
    case "stack":
      return element.children.flatMap(printedTextsOf);
    case "list":
      return element.items.map((item) => (typeof item === "string" ? item : item.text));
    case "table":
      return element.rows.flatMap((row) => [row.label, row.value]);
    case "meter":
      return [element.label, element.valueLabel].filter((text): text is string => Boolean(text));
    case "qr":
    case "hidden":
      return [element.label];
    case "date":
    case "icon":
    case "divider":
    case "spacer":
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

function withDocumentLimits<ElementSchema extends z.ZodType<{ type: string }>>(elementSchema: ElementSchema) {
  return z
    .strictObject({
      version: z.literal(1),
      theme: z.literal("message").describe("The visual style of the receipt."),
      frame: slipFrameSchema,
      elements: z.array(elementSchema).min(1).max(printDocumentLimits.maximumElementCount),
    })
    .refine((document) => elementCount(document.elements) <= printDocumentLimits.maximumElementCount, {
      path: ["elements"],
      error: `A document holds at most ${printDocumentLimits.maximumElementCount} elements, counting children.`,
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

/** Normalizes default `image.rendering: "auto"` to omitted so JSONB equality and retries match consistently. */
export function canonicalizePrintDocument(document: PrintDocument): PrintDocument {
  let changed = false;
  const elements = document.elements.map((element): PrintElement => {
    if (element.type !== "image" || element.rendering !== "auto") return element;
    changed = true;
    return { type: "image", mediaId: element.mediaId, alt: element.alt };
  });
  return changed ? { ...document, elements } : document;
}
