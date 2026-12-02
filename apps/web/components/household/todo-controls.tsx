"use client";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Check, ChevronRight, ListFilter, LockKeyhole, Plus, Printer as PrintIcon, Trash2, Users } from "lucide-react";
import { Choice } from "./common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  addTodoTasksAction,
  createTodoListAction,
  deleteTodoTaskAction,
  printTodoListAction,
  restoreTodoTaskAction,
  setTodoTaskCompletedAction,
  updateTodoTaskAction,
  type TodoChangeResult,
} from "@/lib/household/todo-actions";
import {
  maximumListNameCharacters,
  maximumTagCharacters,
  maximumTaskCharacters,
  parseTaskLine,
} from "@/lib/household/todo-limits";
import type { TodoListDetail, TodoTask } from "@/lib/household/todos";
import { useOperation } from "./household-controls";
import { PageHeader } from "./page-frame";
import { SlipCountdown } from "./slip-countdown";

/** A personal list is the person's own. A shared list belongs to one of their printers. */
export function NewTodoListDialog({ printers }: { printers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  // "personal", or the ID of the printer whose people share the list.
  const [owner, setOwner] = useState("personal");
  const { pending, run, feedback } = useOperation();
  return (
    <Dialog>
      <DialogTrigger render={<Button className="new-list-button" />}>
        <Plus aria-hidden="true" />
        New list
      </DialogTrigger>
      <DialogContent className="form-dialog" showCloseButton>
        <DialogTitle>New list</DialogTitle>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              const listId = await createTodoListAction(name, owner === "personal" ? null : owner);
              if (!listId) throw new Error("This list could not be created.");
              router.push(`/todo/${listId}`);
            });
          }}
        >
          <label className="field">
            List name
            <Input
              name="name"
              required
              maxLength={maximumListNameCharacters}
              placeholder="Saturday errands…"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <Choice label="Who can edit" value={owner} onChange={setOwner}>
            <option value="personal">Just me</option>
            {printers.map((printer) => (
              <option key={printer.id} value={printer.id}>
                Everyone at {printer.name}
              </option>
            ))}
          </Choice>
          <Button type="submit" disabled={pending || !name.trim()}>
            Create list
          </Button>
          {feedback}
        </form>
      </DialogContent>
    </Dialog>
  );
}

type TaskChange =
  | { kind: "add"; tasks: TodoTask[] }
  | { kind: "set-completed"; taskId: string; completed: boolean }
  | { kind: "update"; taskId: string; text: string; tag: string }
  | { kind: "delete"; taskId: string }
  | { kind: "restore"; task: TodoTask };

/** How a change looks before the server confirms it. */
function applyChange(tasks: TodoTask[], change: TaskChange): TodoTask[] {
  switch (change.kind) {
    case "add":
      return [...tasks, ...change.tasks];
    case "set-completed":
      return tasks.map((task) => (task.id === change.taskId ? { ...task, completed: change.completed } : task));
    case "update":
      return tasks.map((task) => (task.id === change.taskId ? { ...task, text: change.text, tag: change.tag } : task));
    case "delete":
      return tasks.filter((task) => task.id !== change.taskId);
    case "restore":
      return [...tasks, change.task].sort(
        (first, second) => first.createdAt.localeCompare(second.createdAt) || first.id.localeCompare(second.id),
      );
  }
}

type Undoable = { message: string; change: TaskChange; save: () => Promise<TodoChangeResult> };

/** A list's tasks. Changes show at once and are saved in the background. */
export function TodoListEditor({ list }: { list: TodoListDetail }) {
  const [tasks, showChange] = useOptimistic(list.tasks, applyChange);
  const [, startTransition] = useTransition();
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [editing, setEditing] = useState<TodoTask>();
  const [undo, setUndo] = useState<Undoable>();
  const [printerId, setPrinterId] = useState(list.printers[0]?.id ?? "");
  const [printing, setPrinting] = useState<{ idempotencyKey: string }>();
  const capture = useRef<HTMLTextAreaElement>(null);

  const tags = [...new Set(tasks.map((task) => task.tag).filter(Boolean))].sort();
  const filter = tags.includes(selectedTag) ? selectedTag : "";
  const filtered = tasks.filter((task) => !filter || task.tag === filter);
  const open = filtered.filter((task) => !task.completed);
  const completed = filtered.filter((task) => task.completed);
  const onPaper = showCompleted ? filtered : open;
  const printer = list.printers.find((candidate) => candidate.id === printerId);
  const lines = draft
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  function save(change: TaskChange, persist: () => Promise<TodoChangeResult>, undoable?: Undoable) {
    setNotice("");
    setUndo(undefined);
    startTransition(async () => {
      showChange(change);
      const result = await persist();
      if (result.outcome === "refused") setNotice(result.reason);
      else if (undoable) setUndo(undoable);
    });
  }

  function addTasks() {
    if (!lines.length) return;
    const added = lines.map((line) => parseTaskLine(line, filter));
    if (added.some((task) => task.text.length > maximumTaskCharacters || task.tag.length > maximumTagCharacters)) {
      setNotice(`Keep each task under ${maximumTaskCharacters} characters and each tag under ${maximumTagCharacters}.`);
      return;
    }
    const now = new Date().toISOString();
    // Tasks from two quick adds are on screen together before either is saved, so each needs its own key.
    const shown = added.map((task) => ({ ...task, id: `adding-${crypto.randomUUID()}`, completed: false, createdAt: now }));
    save({ kind: "add", tasks: shown }, () => addTodoTasksAction(list.id, added));
    if (filter && added.some((task) => task.tag !== filter)) setSelectedTag("");
    setDraft("");
    capture.current?.focus();
  }

  function toggle(task: TodoTask) {
    const completed = !task.completed;
    save({ kind: "set-completed", taskId: task.id, completed }, () => setTodoTaskCompletedAction(task.id, completed), {
      message: completed ? "Task completed" : "Task reopened",
      change: { kind: "set-completed", taskId: task.id, completed: task.completed },
      save: () => setTodoTaskCompletedAction(task.id, task.completed),
    });
  }

  function remove(task: TodoTask) {
    setEditing(undefined);
    save({ kind: "delete", taskId: task.id }, () => deleteTodoTaskAction(task.id), {
      message: "Task deleted",
      change: { kind: "restore", task },
      save: () => restoreTodoTaskAction(list.id, task),
    });
  }

  async function printList() {
    if (!printing || !printer) return;
    const result = await printTodoListAction(
      list.id,
      printer.id,
      { tag: filter, includeCompleted: showCompleted },
      printing.idempotencyKey,
    );
    setPrinting(undefined);
    setNotice(result.outcome === "printed" ? `List sent to ${printer.name}.` : result.reason);
  }

  function row(task: TodoTask) {
    // A task being added has no ID on the server yet.
    const saving = task.id.startsWith("adding-");
    return (
      <li key={task.id} className="task-row" data-completed={task.completed}>
        <label className="task-check">
          <input type="checkbox" checked={task.completed} aria-label={task.text} disabled={saving} onChange={() => toggle(task)} />
          <span aria-hidden="true">{task.completed && <Check />}</span>
        </label>
        <button className="task-title" type="button" aria-label={"Edit " + task.text} disabled={saving} onClick={() => setEditing(task)}>
          <span>{task.text}</span>
          {task.tag && <small>{task.tag}</small>}
        </button>
      </li>
    );
  }

  return (
    <>
      <PageHeader title={list.name} back={{ display: "label", to: { href: "/todo", parent: "To-do" } }} />
      {printing && printer ? (
        <div className="content todo-content">
          <SlipCountdown
            summary={`${onPaper.length} ${onPaper.length === 1 ? "task" : "tasks"} · ${printer.name}`}
            onPrint={printList}
            onStop={() => setPrinting(undefined)}
          />
        </div>
      ) : (
        <>
          <div className="content todo-content task-scroll">
            <div className="list-tools">
              <span className="list-scope">
                {list.printer ? (
                  <>
                    <Users aria-hidden="true" /> Shared · <span className="font-printer">{list.printer.name}</span>
                  </>
                ) : (
                  <>
                    <LockKeyhole aria-hidden="true" /> Personal
                  </>
                )}
              </span>
              {list.printers.length > 1 && (
                <Choice label="Print on" value={printerId} onChange={setPrinterId}>
                  {list.printers.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </Choice>
              )}
              <Button
                variant="outline"
                disabled={!onPaper.length || !printer}
                onClick={() => setPrinting({ idempotencyKey: crypto.randomUUID() })}
              >
                <PrintIcon aria-hidden="true" />
                Print list
              </Button>
            </div>
            <section aria-label="Tasks">
              <div className="task-summary">
                <h2>{open.length} open</h2>
                {tags.length > 0 && (
                  <label className="tag-filter">
                    <ListFilter aria-hidden="true" />
                    <NativeSelect aria-label="Filter by tag" value={filter} onChange={(event) => setSelectedTag(event.target.value)}>
                      <option value="">All tags</option>
                      {tags.map((tag) => (
                        <option key={tag}>{tag}</option>
                      ))}
                    </NativeSelect>
                  </label>
                )}
              </div>
              {open.length ? (
                <ul className="task-list">{open.map(row)}</ul>
              ) : (
                <p className="task-empty">{completed.length ? "All checked off." : "Add your first task below."}</p>
              )}
            </section>
            {completed.length > 0 && (
              <div className="completed-tasks">
                <button type="button" aria-expanded={showCompleted} onClick={() => setShowCompleted(!showCompleted)}>
                  <ChevronRight aria-hidden="true" /> Completed <span>{completed.length}</span>
                </button>
                {showCompleted && <ul className="task-list">{completed.map(row)}</ul>}
              </div>
            )}
            {!list.printers.length && <p className="text-meta">Join a printer to print this list.</p>}
            {notice && (
              <p className="text-meta" role="status">
                {notice}
              </p>
            )}
          </div>
          <div className="composer-dock task-dock">
            {undo && (
              <div className="undo-row">
                <span role="status">{undo.message}</span>
                <button type="button" onClick={() => save(undo.change, undo.save)}>
                  Undo
                </button>
              </div>
            )}
            <form
              className="composer task-composer"
              onSubmit={(event) => {
                event.preventDefault();
                addTasks();
              }}
            >
              <Textarea
                ref={capture}
                aria-label="Task name"
                aria-describedby="task-capture-hint"
                name="task"
                rows={1}
                autoComplete="off"
                enterKeyHint="done"
                placeholder="Add a task…"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    addTasks();
                  }
                }}
              />
              <Button
                size="icon"
                type="submit"
                aria-label={lines.length > 1 ? "Add " + lines.length + " tasks" : "Add task"}
                disabled={!lines.length}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
            </form>
            <p className="capture-hint" id="task-capture-hint">
              {lines.length > 1 ? lines.length + " tasks to add" : "One task per line · #tag optional"}
            </p>
          </div>
        </>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(isOpen) => {
          if (!isOpen) setEditing(undefined);
        }}
      >
        {editing && (
          <DialogContent className="form-dialog" showCloseButton>
            <DialogTitle>Edit task</DialogTitle>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                const values = new FormData(event.currentTarget);
                const text = String(values.get("text")).trim();
                const tag = String(values.get("tag")).trim().replace(/^#/, "");
                if (!text) return;
                save({ kind: "update", taskId: editing.id, text, tag }, () => updateTodoTaskAction(editing.id, { text, tag }));
                if (filter && tag !== filter) setSelectedTag("");
                setEditing(undefined);
              }}
            >
              <label className="field">
                Task
                <Input name="text" required maxLength={maximumTaskCharacters} pattern={".*\\S.*"} defaultValue={editing.text} />
              </label>
              <label className="field">
                Tag
                <Input name="tag" maxLength={maximumTagCharacters} placeholder="Optional" defaultValue={editing.tag} />
              </label>
              <div className="edit-task-actions">
                <Button type="button" variant="ghost" aria-label="Delete task" onClick={() => remove(editing)}>
                  <Trash2 aria-hidden="true" />
                  Delete
                </Button>
                <Button type="submit">Save task</Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
