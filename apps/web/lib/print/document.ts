import { z } from "zod";

// The print document: the one JSON shape every client sends. REST validation, the MCP tool input,
// the published JSON Schema and the TypeScript types all come from the schemas in this file.

export const printDocumentLimits = {
  maximumElementCount: 64,
  maximumCharactersPerText: 2000,
  maximumCharactersPerDocument: 4000,
  maximumCharactersPerQrLink: 512,
  maximumChildrenPerGroup: 8,
  maximumCharactersPerHiddenMessage: 4000,
} as const;

const printedText = z
  .string()
  .min(1)
  .max(printDocumentLimits.maximumCharactersPerText)
  .describe("Text to print. Line breaks are kept.");

const textElementSchema = z.strictObject({
  type: z
    .enum(["heading", "text", "caption", "tag"])
    .describe("heading: large and bold. text: body copy. caption: small. tag: a small boxed label."),
  text: printedText,
});

const qrElementSchema = z.strictObject({
  type: z.literal("qr"),
  href: z
    .url({ protocol: /^https?$/ })
    .max(printDocumentLimits.maximumCharactersPerQrLink)
    .describe("The http or https link the QR code opens."),
  label: printedText.describe("Printed beside the code so people know what it opens."),
});

const hiddenElementSchema = z
  .strictObject({
    type: z.literal("hidden"),
    label: printedText.describe("Printed beside the code, such as “Scan for the answer”."),
    message: z
      .string()
      .min(1)
      .max(printDocumentLimits.maximumCharactersPerHiddenMessage)
      .describe("Never printed. The code opens a page that shows it to the printer's members once they sign in."),
  })
  .describe("A QR code that opens a hidden message, such as a puzzle's answer.");

const dividerElementSchema = z.strictObject({ type: z.literal("divider") });

const singleElementSchemas = [textElementSchema, qrElementSchema, hiddenElementSchema, dividerElementSchema] as const;

const groupElementSchema = z.strictObject({
  type: z
    .enum(["row", "stack"])
    .describe("row: children side by side, spread across the paper. stack: children close together."),
  children: z
    .array(z.discriminatedUnion("type", singleElementSchemas))
    .min(1)
    .max(printDocumentLimits.maximumChildrenPerGroup),
});

export const printElementSchema = z.discriminatedUnion("type", [...singleElementSchemas, groupElementSchema]);

function printedCharacterCount(elements: readonly z.infer<typeof printElementSchema>[]): number {
  let characterCount = 0;
  for (const element of elements) {
    if ("children" in element) characterCount += printedCharacterCount(element.children);
    else if (element.type === "qr" || element.type === "hidden") characterCount += element.label.length;
    else if (element.type !== "divider") characterCount += element.text.length;
  }
  return characterCount;
}

function elementCount(elements: readonly z.infer<typeof printElementSchema>[]): number {
  return elements.reduce(
    (count, element) => count + 1 + ("children" in element ? element.children.length : 0),
    0,
  );
}

export const printDocumentSchema = z
  .strictObject({
    version: z.literal(1),
    theme: z.literal("message").describe("The visual style of the slip."),
    elements: z.array(printElementSchema).min(1).max(printDocumentLimits.maximumElementCount),
  })
  .refine((document) => elementCount(document.elements) <= printDocumentLimits.maximumElementCount, {
    path: ["elements"],
    error: `A document holds at most ${printDocumentLimits.maximumElementCount} elements, counting children.`,
  })
  .refine(
    (document) => printedCharacterCount(document.elements) <= printDocumentLimits.maximumCharactersPerDocument,
    {
      path: ["elements"],
      error: `A document prints at most ${printDocumentLimits.maximumCharactersPerDocument} characters in total.`,
    },
  );

/**
 * A photo the app stored, which prints dithered across the slip. Only documents the app composes
 * carry photos. The REST and MCP schema above does not accept them yet.
 */
export type PhotoElement = {
  type: "photo";
  mediaId: string;
  description: string;
  /** A short silent clip of the moment, played on screen. Paper shows the photo. */
  clipMediaId?: string;
};
export type PrintElement = z.infer<typeof printElementSchema> | PhotoElement;
export type PrintDocument = Omit<z.infer<typeof printDocumentSchema>, "elements"> & { elements: PrintElement[] };
