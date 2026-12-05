import { and, desc, eq, exists, isNull, or, sql } from "drizzle-orm";
import { note, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { serviceOrigin } from "@/lib/environment";
import { maximumNoteBodyCharacters, maximumNoteTitleCharacters } from "@receipty/shared/note-limits";
import type { PrintDocument } from "@receipty/shared/print-document";
import { PrintDocumentRenderError, slipFontPrints, unprintableTextRefusal } from "@/lib/print/render";
import { renderSlip, submitPrintJobAsMember, type RenderedSlip, type SubmitPrintJobResult } from "@/lib/print/submit";
import { memberPrinters } from "./membership";

function noteOpenableBy(userId: string) {
  return or(
    eq(note.ownerUserId, userId),
    exists(
      database()
        .select({ found: sql`1` })
        .from(printerMember)
        .innerJoin(printerOwnership, and(eq(printerOwnership.id, printerMember.periodId), isNull(printerOwnership.closedAt)))
        .where(and(eq(printerMember.periodId, note.ownershipPeriodId), eq(printerMember.userId, userId))),
    ),
  );
}

export type NotePrinter = { id: string; name: string; icon: string; color: string };
export type NoteSummary = {
  id: string;
  title: string;
  body: string;
  printer: NotePrinter | null;
  updatedAt: Date;
};

export type NoteDetail = {
  id: string;
  title: string;
  body: string;
  printer: NotePrinter | null;
  updatedAt: Date;
  printers: NotePrinter[];
};

export async function listNotes(actor: { userId: string }): Promise<NoteSummary[]> {
  const rows = await database()
    .select({
      id: note.id,
      title: note.title,
      body: note.body,
      updatedAt: note.updatedAt,
      printerId: printerOwnership.id,
      printerName: printerOwnership.name,
      icon: printerOwnership.icon,
      color: printerOwnership.color,
    })
    .from(note)
    .leftJoin(printerOwnership, eq(printerOwnership.id, note.ownershipPeriodId))
    .where(noteOpenableBy(actor.userId))
    .orderBy(sql`${note.ownerUserId} IS NULL`, desc(note.updatedAt), note.id);
  return rows.map(({ printerId, printerName, icon, color, ...entry }) => ({
    ...entry,
    printer: printerId && printerName && icon && color ? { id: printerId, name: printerName, icon, color } : null,
  }));
}

export async function readNote(actor: { userId: string }, noteId: string): Promise<NoteDetail | null> {
  const [noteRecord] = await database()
    .select({
      id: note.id,
      title: note.title,
      body: note.body,
      updatedAt: note.updatedAt,
      ownershipPeriodId: note.ownershipPeriodId,
    })
    .from(note)
    .where(and(eq(note.id, noteId), noteOpenableBy(actor.userId)));
  if (!noteRecord) return null;
  const ownPrinters = (await memberPrinters(actor.userId)).map(({ id, name, icon, color }) => ({ id, name, icon, color }));
  const sharedPrinter = ownPrinters.find((candidate) => candidate.id === noteRecord.ownershipPeriodId) ?? null;
  if (noteRecord.ownershipPeriodId && !sharedPrinter) throw new Error(`Shared note ${noteId} opened without its printer.`);
  return {
    id: noteRecord.id,
    title: noteRecord.title,
    body: noteRecord.body,
    updatedAt: noteRecord.updatedAt,
    printer: sharedPrinter,
    printers: sharedPrinter
      ? [sharedPrinter, ...ownPrinters.filter((candidate) => candidate.id !== sharedPrinter.id)]
      : ownPrinters,
  };
}

async function validateNoteContent(
  title: string,
  body: string,
): Promise<{ ok: true; title: string; body: string } | { ok: false; reason: string }> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return { ok: false, reason: "Name the note." };
  if (cleanTitle.length > maximumNoteTitleCharacters)
    return { ok: false, reason: `Keep the title to ${maximumNoteTitleCharacters} characters.` };
  if (body.length > maximumNoteBodyCharacters)
    return { ok: false, reason: `Keep the note to ${maximumNoteBodyCharacters.toLocaleString("en-US")} characters.` };
  const titleRefusal = await unprintableTextRefusal(cleanTitle, "this title");
  if (titleRefusal) return { ok: false, reason: titleRefusal.reason };
  if (body.trim()) {
    const bodyRefusal = await unprintableTextRefusal(body, "this note");
    if (bodyRefusal) return { ok: false, reason: bodyRefusal.reason };
  }
  return { ok: true, title: cleanTitle, body };
}

export async function createNote(
  actor: { userId: string },
  title: string,
  body: string,
  sharedWithOwnershipPeriodId: string | null,
): Promise<{ noteId: string } | { reason: string }> {
  const checked = await validateNoteContent(title, body);
  if (!checked.ok) return { reason: checked.reason };
  if (sharedWithOwnershipPeriodId && !(await memberPrinters(actor.userId, sharedWithOwnershipPeriodId)).length)
    return { reason: "You are no longer at that printer. Share the note with another, or keep it personal." };
  const [created] = await database()
    .insert(note)
    .values({
      title: checked.title,
      body: checked.body,
      ownerUserId: sharedWithOwnershipPeriodId ? null : actor.userId,
      ownershipPeriodId: sharedWithOwnershipPeriodId,
    })
    .returning({ id: note.id });
  return { noteId: created.id };
}

export async function updateNote(
  actor: { userId: string },
  noteId: string,
  draft: { title: string; body: string },
): Promise<{ updatedAt: Date } | false | { reason: string }> {
  const checked = await validateNoteContent(draft.title, draft.body);
  if (!checked.ok) return { reason: checked.reason };
  const [updated] = await database()
    .update(note)
    .set({ title: checked.title, body: checked.body, updatedAt: sql`now()` })
    .where(and(eq(note.id, noteId), noteOpenableBy(actor.userId)))
    .returning({ updatedAt: note.updatedAt });
  return updated ? { updatedAt: updated.updatedAt } : false;
}

export async function deleteNote(actor: { userId: string }, noteId: string): Promise<boolean> {
  const deleted = await database()
    .delete(note)
    .where(and(eq(note.id, noteId), noteOpenableBy(actor.userId)))
    .returning({ id: note.id });
  return deleted.length === 1;
}

export function noteDocument(
  item: { id: string; title: string; body: string; printer: { name: string } | null },
  origin = serviceOrigin(),
): PrintDocument {
  const scope = item.printer ? `Shared note · ${item.printer.name}` : "Personal note";
  const body = item.body.trim();
  return {
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: item.title },
      { type: "caption", text: scope },
      { type: "divider" },
      ...(body ? [{ type: "text", text: body } as const] : []),
      { type: "qr", href: `${origin}/notes/${item.id}`, label: "Open live note" },
    ],
  };
}

export type PrintNoteResult = { outcome: "printed" } | { outcome: "refused"; reason: string };

async function unprintableNoteReason(item: NoteDetail): Promise<string | null> {
  if (!(await slipFontPrints(item.title)))
    return "The printer can’t print some characters in this note’s title. Edit the title, then print again.";
  if (item.body.trim() && !(await slipFontPrints(item.body)))
    return "The printer can’t print some characters in this note. Edit the note, then print again.";
  if (item.printer && !(await slipFontPrints(item.printer.name)))
    return "The printer can’t print some characters in its own name. Rename it in Printer settings, then print again.";
  return null;
}

export async function printNote(
  actor: { userId: string },
  noteId: string,
  ownershipPeriodId: string,
  idempotencyKey: string,
): Promise<PrintNoteResult> {
  const existingNote = await readNote(actor, noteId);
  if (!existingNote) return { outcome: "refused", reason: "This note is private or you no longer belong to its printer." };
  let slip: RenderedSlip;
  try {
    slip = await renderSlip(noteDocument(existingNote));
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    const reason = await unprintableNoteReason(existingNote);
    return { outcome: "refused", reason: reason ?? error.message };
  }
  const result: SubmitPrintJobResult | null = await submitPrintJobAsMember(actor, ownershipPeriodId, {
    ...slip,
    idempotencyKey,
  });
  if (!result) return { outcome: "refused", reason: "You are no longer at that printer." };
  if (result.outcome === "idempotency_key_reused") return { outcome: "refused", reason: "This note changed. Print again." };
  return { outcome: "printed" };
}
