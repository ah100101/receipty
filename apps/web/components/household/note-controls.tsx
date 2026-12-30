"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Ellipsis, LockKeyhole, Plus, Printer as PrintIcon, Trash2, Users } from "lucide-react";
import { maximumNoteBodyCharacters, maximumNoteTitleCharacters } from "@receipty/shared/note-limits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createNoteAction, deleteNoteAction, printNoteAction, updateNoteAction } from "@/lib/household/note-actions";
import type { NoteDetail } from "@/lib/household/notes";
import { Choice, StatusLine } from "./common";
import { PrinterName } from "./identity";
import { PageHeader } from "./page-frame";
import { useOperation } from "./use-operation";

const autoSaveDebounceMilliseconds = 650;

export function NewNoteDialog({ printers }: { printers: { id: string; name: string }[] }) {
  const [title, setTitle] = useState("");
  const [selectedOwnerScope, setSelectedOwnerScope] = useState("personal");
  const { pending, run, feedback } = useOperation();
  return (
    <Dialog>
      <DialogTrigger render={<Button className="new-list-button" />}>
        <Plus aria-hidden="true" />
        New note
      </DialogTrigger>
      <DialogContent className="form-dialog" showCloseButton>
        <DialogTitle>New note</DialogTitle>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              if (!title.trim()) throw new Error("Name the note.");
              const refusal = await createNoteAction(
                title,
                selectedOwnerScope === "personal" ? null : selectedOwnerScope,
              );
              throw new Error(refusal.reason);
            });
          }}
        >
          <label className="field">
            Title
            <Input
              name="noteTitle"
              autoComplete="off"
              required
              maxLength={maximumNoteTitleCharacters}
              placeholder="Wi-Fi password, chili recipe…"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <Choice label="Who can edit" value={selectedOwnerScope} onChange={setSelectedOwnerScope}>
            <option value="personal">Just me</option>
            {printers.map((printer) => (
              <option key={printer.id} value={printer.id}>
                Everyone at {printer.name}
              </option>
            ))}
          </Choice>
          <Button type="submit" pending={pending}>
            Create note
          </Button>
          {feedback}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NoteMenu({ note, title }: { note: NoteDetail; title: string }) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const remove = useOperation();
  const displayTitle = title.trim() || note.title;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Note options" title="Note options" />}>
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
            <Trash2 aria-hidden="true" />
            Delete note
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete {displayTitle}?</DialogTitle>
            <DialogDescription>
              {note.printer
                ? `This note goes for everyone at ${note.printer.name}. This can’t be undone.`
                : "This can’t be undone."}
            </DialogDescription>
          </DialogHeader>
          {remove.feedback}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              variant="destructive"
              pending={remove.pending}
              onClick={() =>
                remove.run(async () => {
                  const refusal = await deleteNoteAction(note.id);
                  throw new Error(refusal.reason);
                })
              }
            >
              Delete note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type SaveState = "saved" | "unsaved" | "saving" | "error";

export function NoteEditor({ note }: { note: NoteDetail }) {
  const router = useRouter();
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [selectedPrinterId, setSelectedPrinterId] = useState(note.printers[0]?.id ?? "");
  const [printingNote, setPrintingNote] = useState(false);

  const isActiveRef = useRef(true);
  const savedSnapshotRef = useRef({ title: note.title.trim(), body: note.body });
  const latestDraftRef = useRef({ title: note.title, body: note.body });
  const latestKnownUpdatedAtMsRef = useRef(note.updatedAt.getTime());
  const debounceTimerRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<boolean> | null>(null);

  const selectedPrinter = note.printers.find((candidate) => candidate.id === selectedPrinterId);
  const hasUnsavedChanges = () =>
    latestDraftRef.current.title.trim() !== savedSnapshotRef.current.title ||
    latestDraftRef.current.body !== savedSnapshotRef.current.body;

  function flushSave(): Promise<boolean> {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (inFlightSaveRef.current) {
      return inFlightSaveRef.current.then((previousOk) => (hasUnsavedChanges() ? flushSave() : previousOk));
    }
    if (!hasUnsavedChanges()) {
      setSaveState("saved");
      return Promise.resolve(true);
    }

    const savePromise = (async (): Promise<boolean> => {
      let savedAny = false;
      while (hasUnsavedChanges()) {
        const snapshot = { title: latestDraftRef.current.title.trim(), body: latestDraftRef.current.body };
        if (!snapshot.title) {
          setError("Name the note.");
          setSaveState("error");
          return false;
        }
        setSaveState("saving");
        setError("");
        try {
          const result = await updateNoteAction(note.id, snapshot);
          if (result.outcome === "refused") {
            setError(result.reason);
            setSaveState("error");
            return false;
          }
          savedSnapshotRef.current = snapshot;
          latestKnownUpdatedAtMsRef.current = Math.max(
            latestKnownUpdatedAtMsRef.current,
            Date.parse(result.updatedAt),
          );
          savedAny = true;
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "This note was not saved. Try again.");
          setSaveState("error");
          return false;
        }
      }
      setSaveState("saved");
      if (savedAny && !isActiveRef.current) router.refresh();
      return true;
    })().finally(() => {
      inFlightSaveRef.current = null;
    });

    inFlightSaveRef.current = savePromise;
    return savePromise;
  }

  const flushPendingDraft = useEffectEvent(() => {
    if (hasUnsavedChanges()) void flushSave();
  });

  useEffect(() => {
    const incomingUpdatedAtMs = note.updatedAt.getTime();
    if (incomingUpdatedAtMs <= latestKnownUpdatedAtMsRef.current) return;
    if (hasUnsavedChanges() || inFlightSaveRef.current) return;
    latestKnownUpdatedAtMsRef.current = incomingUpdatedAtMs;
    savedSnapshotRef.current = { title: note.title.trim(), body: note.body };
    latestDraftRef.current = { title: note.title, body: note.body };
    setTitle(note.title);
    setBody(note.body);
    setSaveState("saved");
  }, [note.body, note.title, note.updatedAt]);

  useEffect(() => {
    isActiveRef.current = true;
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPendingDraft();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges() || inFlightSaveRef.current) {
        event.preventDefault();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      isActiveRef.current = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      flushPendingDraft();
    };
  }, []);

  function scheduleSave() {
    if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void flushSave();
    }, autoSaveDebounceMilliseconds);
  }

  function updateDraft(next: { title: string; body: string }) {
    latestDraftRef.current = next;
    setTitle(next.title);
    setBody(next.body);
    setStatus("");
    setError("");
    setSaveState(hasUnsavedChanges() ? "unsaved" : "saved");
    scheduleSave();
  }

  async function printNote() {
    if (!selectedPrinter) return;
    setStatus("");
    setError("");
    setPrintingNote(true);
    try {
      const saved = await flushSave();
      if (!saved) return;
      const result = await printNoteAction(note.id, selectedPrinter.id, crypto.randomUUID());
      if (result.outcome === "printed") setStatus(`Note sent to ${selectedPrinter.name}.`);
      else setError(result.reason);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This note could not be printed. Try again.");
    } finally {
      setPrintingNote(false);
    }
  }

  const saveIndicator =
    saveState === "saving"
      ? "Saving…"
      : saveState === "unsaved"
        ? "Unsaved changes"
        : saveState === "error"
          ? "Not saved"
          : "Saved";

  return (
    <>
      <PageHeader
        title="Note"
        back={{ display: "label", to: { href: "/notes", parent: "Notes" } }}
        action={<NoteMenu note={note} title={title} />}
      />
      <div className="content note-content note-scroll">
        <div className="list-tools">
          <span className="list-scope">
            {note.printer ? (
              <>
                <Users aria-hidden="true" /> Shared · <PrinterName name={note.printer.name} />
              </>
            ) : (
              <>
                <LockKeyhole aria-hidden="true" /> Personal
              </>
            )}
          </span>
          {note.printers.length > 1 && (
            <Choice label="Print on" value={selectedPrinterId} onChange={setSelectedPrinterId}>
              {note.printers.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </Choice>
          )}
          <Button
            variant="outline"
            pending={printingNote}
            disabled={!selectedPrinter || !title.trim()}
            onClick={() => void printNote()}
          >
            <PrintIcon aria-hidden="true" />
            Print note
          </Button>
        </div>
        <div className="note-editor">
          <label className="field">
            <span className="sr-only">Note title</span>
            <Input
              name="noteTitle"
              className="note-title-input"
              autoComplete="off"
              maxLength={maximumNoteTitleCharacters}
              placeholder="Note title…"
              value={title}
              onChange={(event) => updateDraft({ title: event.target.value, body })}
              onBlur={() => {
                if (hasUnsavedChanges()) void flushSave();
              }}
            />
          </label>
          <label className="field note-body-field">
            <span className="sr-only">Note body</span>
            <Textarea
              name="noteBody"
              className="note-body-input"
              rows={12}
              maxLength={maximumNoteBodyCharacters}
              placeholder="Write a note…"
              value={body}
              onChange={(event) => updateDraft({ title, body: event.target.value })}
              onBlur={() => {
                if (hasUnsavedChanges()) void flushSave();
              }}
            />
          </label>
          <div className="note-meta-bar">
            <span className="text-meta" role="status" aria-live="polite">
              {saveIndicator}
            </span>
            <span className="text-meta note-char-count">
              {body.length.toLocaleString("en-US")} / {maximumNoteBodyCharacters.toLocaleString("en-US")}
            </span>
          </div>
        </div>
        {!note.printers.length && <p className="text-meta">Join a printer to print this note.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <StatusLine message={status} />
      </div>
    </>
  );
}
