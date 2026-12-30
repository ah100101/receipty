import Link from "next/link";
import { ChevronRight, StickyNote } from "lucide-react";
import { cachedMemberPrinters } from "@/lib/cached-reads";
import { listNotes, readNote, type NoteSummary } from "@/lib/household/notes";
import { requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { ClockTime } from "./clock-time";
import { ViewRefresher } from "./household-controls";
import { PrinterName, PrinterTile } from "./identity";
import { NewNoteDialog, NoteEditor } from "./note-controls";
import { TitledContent } from "./page-frame";

function noteExcerpt(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (!flat) return "Empty note";
  return flat.length > 100 ? flat.slice(0, 99).trimEnd() + "…" : flat;
}

function NoteLink({ note, showsPrinter }: { note: NoteSummary; showsPrinter: boolean }) {
  return (
    <Link className="todo-list-link note-list-link" href={`/notes/${note.id}`}>
      <StickyNote size={22} aria-hidden="true" className="note-row-icon" data-color={note.printer?.color} />
      <span className="list-preview">
        <strong>{note.title}</strong>
        <small>{noteExcerpt(note.body)}</small>
        {showsPrinter && note.printer && (
          <small className="list-printer">
            <PrinterTile printer={note.printer} size={20} />
            <PrinterName name={note.printer.name} />
          </small>
        )}
      </span>
      <span className="text-meta note-updated">
        <ClockTime instant={note.updatedAt} form="feed" />
      </span>
      <ChevronRight aria-hidden="true" />
    </Link>
  );
}

export async function NotesIndexContent() {
  const person = await requireFullModePerson();
  const [notes, printers] = await Promise.all([listNotes(person), cachedMemberPrinters(person.userId)]);
  const sections = [
    { title: "Personal", notes: notes.filter((entry) => !entry.printer) },
    { title: "Shared", notes: notes.filter((entry) => entry.printer) },
  ];
  return (
    <div className="content note-content list-index">
      <ViewRefresher renderKey={crypto.randomUUID()} />
      {sections.map(
        (section) =>
          section.notes.length > 0 && (
            <section key={section.title}>
              <h2>{section.title}</h2>
              {section.notes.map((entry) => (
                <NoteLink key={entry.id} note={entry} showsPrinter={printers.length > 1} />
              ))}
            </section>
          ),
      )}
      {!notes.length && <p className="text-meta">Create a note for yourself or for your printer.</p>}
      <NewNoteDialog printers={printers.map(({ id, name }) => ({ id, name }))} />
    </div>
  );
}

export async function NoteScreen({ address }: { address: Promise<{ noteId: string }> }) {
  const { noteId } = await address;
  const person = await requireFullModePerson();
  const found = isUuid(noteId) ? await readNote(person, noteId) : null;
  if (!found)
    return (
      <TitledContent title="Notes">
        <p>This note is private or you no longer belong to its printer.</p>
        <Link className="text-link" href="/notes">
          Your notes
        </Link>
      </TitledContent>
    );
  return (
    <>
      <ViewRefresher renderKey={crypto.randomUUID()} />
      <NoteEditor key={found.id} note={found} />
    </>
  );
}
