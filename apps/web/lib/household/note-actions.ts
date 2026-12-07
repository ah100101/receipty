"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { fullModeMember } from "./session";
import { isUuid } from "@/lib/uuid";
import { createNote, deleteNote, printNote, updateNote, type PrintNoteResult } from "./notes";

export type NoteSaveResult = { outcome: "saved"; updatedAt: string } | { outcome: "refused"; reason: string };

const refused = (reason: string) => ({ outcome: "refused", reason }) as const;
const notAllowed = refused("This note is private or you no longer belong to its printer.");

export async function createNoteAction(
  title: string,
  sharedWithPrinterId: string | null,
): Promise<{ reason: string }> {
  const member = await fullModeMember();
  if (!member || typeof title !== "string" || (sharedWithPrinterId !== null && !isUuid(sharedWithPrinterId)))
    return { reason: "This note could not be created." };
  const created = await createNote(member, title, "", sharedWithPrinterId);
  if ("reason" in created) return created;
  refresh();
  redirect("/notes/" + created.noteId);
}

export async function updateNoteAction(
  noteId: string,
  draft: { title: string; body: string },
): Promise<NoteSaveResult> {
  if (!isUuid(noteId) || typeof draft?.title !== "string" || typeof draft?.body !== "string") return notAllowed;
  const member = await fullModeMember();
  if (!member) return refused("Sign in again to save this note.");
  const updated = await updateNote(member, noteId, draft);
  if (updated === false) return notAllowed;
  if ("reason" in updated) return refused(updated.reason);
  refresh();
  return { outcome: "saved", updatedAt: updated.updatedAt.toISOString() };
}

export async function deleteNoteAction(noteId: string): Promise<{ reason: string }> {
  const member = await fullModeMember();
  if (!member) return { reason: "Sign in again to delete this note." };
  if (!isUuid(noteId) || !(await deleteNote(member, noteId))) return { reason: notAllowed.reason };
  refresh();
  redirect("/notes");
}

export async function printNoteAction(
  noteId: string,
  printerId: string,
  idempotencyKey: string,
): Promise<PrintNoteResult> {
  if (!isUuid(noteId) || !isUuid(printerId) || !isUuid(idempotencyKey)) return notAllowed;
  const member = await fullModeMember();
  if (!member) return refused("Sign in again to print.");
  return printNote(member, noteId, printerId, idempotencyKey);
}
