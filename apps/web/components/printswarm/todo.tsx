"use client";
import { useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  ChevronRight,
  ListFilter,
  ListTodo,
  LockKeyhole,
  Plus,
  Printer as PrintIcon,
  Sun,
  Trash2,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { toast } from "sonner";
import { Choice, Unavailable } from "./common";
import { accessibleLists } from "@/lib/prototype/data";
import { PrinterName, PrinterTile } from "./identity";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, reviewHref, updateReview, useReview } from "./review";
import { PrintCountdown } from "./countdown";
import { submitSlip } from "./destination";
import { type Printer, type TodoList } from "@/lib/prototype/fixtures";
import { type PrintDocument } from "@/lib/prototype/print-document";
type Task = TodoList["tasks"][number];

function listDocument(list: TodoList, tasks: Task[]): PrintDocument {
  return {
    title: list.name,
    audience: list.owner ? "Personal list" : "Shared printer list",
    printerId: list.printerId,
    theme: "list",
    elements: [
      ...tasks.map((t) => ({
        type: "text" as const,
        text: (t.done ? "[x] " : "[ ] ") + t.text + (t.tag ? " · " + t.tag : ""),
      })),
      {
        type: "qr",
        label: "Open live list",
        href: "/printers/" + list.printerId + "/todo/" + list.id,
      },
    ],
  };
}
export function Todo({ printerId, listId }: { printerId?: string; listId?: string }) {
  const { data, viewer, owned, scenario, mode } = useReview();
  const printers = printerId ? owned.filter((printer) => printer.id === printerId) : owned;
  if (!printers.length || scenario === "guest" || mode === "service") return <Unavailable />;
  const available = accessibleLists(data, viewer, printers);
  if (!listId)
    return (
      <ListIndex
        key={viewer + printers.map((p) => p.id).join("/")}
        printers={printers}
        lists={available}
      />
    );
  const list = available.find((list) => list.id === listId);
  if (!list)
    return <Unavailable message="This list is private or you no longer belong to its printer." />;
  return (
    <ListEditor
      key={[viewer, list.printerId, list.id].join("/")}
      list={list}
      printer={printers.find((p) => p.id === list.printerId)!}
    />
  );
}
function ListEditor({ list, printer }: { list: TodoList; printer: Printer }) {
  const { viewer, scenario } = useReview();
  const [draft, setDraft] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [printDraft, setPrintDraft] = useState<PrintDocument>();
  const [editing, setEditing] = useState<Task>();
  const [undo, setUndo] = useState<{
    message: string;
    restore: (tasks: Task[]) => Task[];
  }>();
  const capture = useRef<HTMLTextAreaElement>(null);
  const tags = Array.from(new Set(list.tasks.map((task) => task.tag).filter(Boolean))).sort();
  const filter = tags.includes(selectedTag) ? selectedTag : "";
  const filtered = list.tasks.filter((task) => !filter || task.tag === filter);
  const open = filtered.filter((task) => !task.done);
  const completed = filtered.filter((task) => task.done);
  const onPaper = showCompleted ? [...open, ...completed] : open;
  const lines = draft
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  function changeTasks(change: (tasks: Task[]) => Task[]) {
    updateReview((data) => ({
      ...data,
      lists: data.lists.map((current) =>
        current.id === list.id && current.printerId === printer.id
          ? { ...current, tasks: change(current.tasks) }
          : current,
      ),
    }));
  }
  function addTasks() {
    if (!lines.length) return;
    const added = lines.map((line) => {
      const match = line.match(/^(.+?)\s+#([\p{L}\p{N}_-]+)$/u);
      return {
        id: crypto.randomUUID(),
        text: match?.[1].trim() ?? line,
        tag: match?.[2] ?? filter,
        done: false,
      };
    });
    changeTasks((tasks) => [...tasks, ...added]);
    if (filter && added.some((task) => task.tag !== filter)) setSelectedTag("");
    setDraft("");
    setUndo(undefined);
    capture.current?.focus();
  }
  function toggle(task: Task) {
    changeTasks((tasks) =>
      tasks.map((item) => (item.id === task.id ? { ...item, done: !task.done } : item)),
    );
    setUndo({
      message: task.done ? "Task reopened" : "Task completed",
      restore: (tasks) =>
        tasks.map((item) => (item.id === task.id ? { ...item, done: task.done } : item)),
    });
  }
  function remove(task: Task) {
    const position = list.tasks.findIndex((item) => item.id === task.id);
    changeTasks((tasks) => tasks.filter((item) => item.id !== task.id));
    setUndo({
      message: "Task deleted",
      restore: (tasks) => {
        const restored = [...tasks];
        if (!tasks.some((item) => item.id === task.id)) restored.splice(position, 0, task);
        return restored;
      },
    });
    setEditing(undefined);
  }
  function row(task: Task) {
    return (
      <li key={task.id} className="task-row" data-completed={task.done}>
        <label className="task-check">
          <input
            type="checkbox"
            checked={task.done}
            aria-label={task.text}
            onChange={() => toggle(task)}
          />
          <span aria-hidden="true">{task.done && <Check />}</span>
        </label>
        <button
          className="task-title"
          type="button"
          aria-label={"Edit " + task.text}
          onClick={() => setEditing(task)}
        >
          <span>{task.text}</span>
          {task.tag && <small>{task.tag}</small>}
        </button>
      </li>
    );
  }
  return (
    <Workspace>
      <PageHeader title={list.name} back={{ href: "/todo", parent: "To-do" }} />
      {printDraft ? (
        <div className="content todo-content">
          <PrintCountdown
            document={printDraft}
            destinations={[printer]}
            summary={onPaper.length + (onPaper.length === 1 ? " task" : " tasks")}
            onStop={() => setPrintDraft(undefined)}
            onPrint={() => {
              submitSlip({
                document: printDraft,
                destinations: [printer.id],
                viewer,
                scenario,
                ...(list.owner && { privateOwner: viewer }),
              });
              setPrintDraft(undefined);
              toast.success("List sent to " + printer.name);
            }}
          />
        </div>
      ) : (
        <>
          <div className="content todo-content task-scroll">
            <div className="list-tools">
              <span className="list-scope">
                {list.owner ? <LockKeyhole /> : <Users />} {list.owner ? "Personal" : "Shared"} ·{" "}
                <PrinterName printer={printer} />
              </span>
              <Button
                variant="outline"
                disabled={!onPaper.length}
                onClick={() => setPrintDraft(listDocument(list, onPaper))}
              >
                <PrintIcon aria-hidden="true" />
                Print list
              </Button>
            </div>
            <section aria-label="Tasks">
              <div className="task-summary">
                <h2>{open.length} open</h2>
                {!!tags.length && (
                  <label className="tag-filter">
                    <ListFilter aria-hidden="true" />
                    <NativeSelect
                      aria-label="Filter by tag"
                      value={filter}
                      onChange={(event) => setSelectedTag(event.target.value)}
                    >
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
                <p className="task-empty">
                  {completed.length ? "All checked off." : "Add your first task below."}
                </p>
              )}
            </section>
            {!!completed.length && (
              <div className="completed-tasks">
                <button
                  type="button"
                  aria-expanded={showCompleted}
                  onClick={() => setShowCompleted(!showCompleted)}
                >
                  <ChevronRight aria-hidden="true" /> Completed <span>{completed.length}</span>
                </button>
                {showCompleted && <ul className="task-list">{completed.map(row)}</ul>}
              </div>
            )}
          </div>
          <div className="composer-dock task-dock">
            {undo && (
              <div className="undo-row">
                <span role="status">{undo.message}</span>
                <button
                  type="button"
                  onClick={() => {
                    changeTasks(undo.restore);
                    setUndo(undefined);
                  }}
                >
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
              {lines.length > 1
                ? lines.length + " tasks to add"
                : "One task per line · #tag optional"}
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
                const tag = String(values.get("tag")).trim();
                if (!text) return;
                changeTasks((tasks) =>
                  tasks.map((task) => (task.id === editing.id ? { ...task, text, tag } : task)),
                );
                if (filter && tag !== filter) setSelectedTag("");
                setEditing(undefined);
              }}
            >
              <label className="field">
                Task
                <Input name="text" required pattern={".*\\S.*"} defaultValue={editing.text} />
              </label>
              <label className="field">
                Tag
                <Input name="tag" placeholder="Optional" defaultValue={editing.tag} />
              </label>
              <div className="edit-task-actions">
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Delete task"
                  onClick={() => remove(editing)}
                >
                  <Trash2 aria-hidden="true" />
                  Delete
                </Button>
                <Button type="submit">Save task</Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </Workspace>
  );
}

function ListIndex({ printers, lists }: { printers: Printer[]; lists: TodoList[] }) {
  const { viewer, query } = useReview();
  const router = useRouter();
  const [visibility, setVisibility] = useState("personal");
  const [printerId, setPrinterId] = useState(printers[0].id);
  return (
    <Workspace>
      <PageHeader title="To-do" icon={<ListTodo className="todo-mark" aria-hidden="true" />} />
      <div className="content todo-content list-index">
        <ReviewLink href="/todo/today" className="today-link">
          <Sun aria-hidden="true" />
          <strong>Today</strong>
          <ChevronRight aria-hidden="true" />
        </ReviewLink>
        {["Personal", "Shared"].map((section) => {
          const items = lists.filter((list) => Boolean(list.owner) === (section === "Personal"));
          return (
            items.length > 0 && (
              <section key={section}>
                <h2>{section}</h2>
                {items.map((list) => {
                  const printer = printers.find((item) => item.id === list.printerId)!;
                  const open = list.tasks.filter((task) => !task.done);
                  const preview = open
                    .slice(0, 2)
                    .map((task) => task.text)
                    .join(" · ");
                  return (
                    <ReviewLink
                      className="todo-list-link"
                      key={printer.id + "/" + list.id}
                      href={"/printers/" + printer.id + "/todo/" + list.id}
                    >
                      <svg
                        width="28"
                        height="28"
                        viewBox="0 0 28 28"
                        fill="none"
                        aria-hidden="true"
                        className="list-progress"
                        data-color={printer.color}
                      >
                        <circle cx="14" cy="14" r="10" stroke="var(--rule)" strokeWidth="3" />
                        {list.tasks.length > 0 && (
                          <circle
                            cx="14"
                            cy="14"
                            r="10"
                            stroke="currentColor"
                            strokeWidth="3"
                            pathLength="100"
                            strokeDasharray={
                              (100 * (list.tasks.length - open.length)) / list.tasks.length + " 100"
                            }
                            transform="rotate(-90 14 14)"
                          />
                        )}
                      </svg>
                      <span className="list-preview">
                        <strong>{list.name}</strong>
                        <small>
                          {preview || (list.tasks.length ? "All checked off" : "Empty list")}
                        </small>
                        {printers.length > 1 && (
                          <small className="list-printer">
                            <PrinterTile printer={printer} size={20} />
                            <PrinterName printer={printer} />
                          </small>
                        )}
                      </span>
                      <span className="open-count">
                        {open.length}
                        <span className="sr-only"> open tasks</span>
                      </span>
                      <ChevronRight aria-hidden="true" />
                    </ReviewLink>
                  );
                })}
              </section>
            )
          );
        })}
        {!lists.length && <p className="text-meta">Create a list for yourself or your printer.</p>}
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
                const name = String(new FormData(event.currentTarget).get("name")).trim();
                if (!name) return;
                const id = crypto.randomUUID();
                updateReview((data) => ({
                  ...data,
                  lists: [
                    ...data.lists,
                    {
                      id,
                      name,
                      printerId,
                      owner: visibility === "personal" ? viewer : undefined,
                      fresh: data.freshAccounts.includes(viewer),
                      tasks: [],
                    },
                  ],
                }));
                router.push(reviewHref("/printers/" + printerId + "/todo/" + id, query));
              }}
            >
              <label className="field">
                List name
                <Input name="name" required pattern={".*\\S.*"} placeholder="Saturday errands…" />
              </label>
              {printers.length > 1 && (
                <Choice label="Printer" value={printerId} onChange={setPrinterId}>
                  {printers.map((printer) => (
                    <option key={printer.id} value={printer.id}>
                      {printer.name}
                    </option>
                  ))}
                </Choice>
              )}
              <Choice label="Who can edit" value={visibility} onChange={setVisibility}>
                <option value="personal">Just me</option>
                <option value="shared">
                  Everyone at {printers.find((p) => p.id === printerId)?.name}
                </option>
              </Choice>
              <Button type="submit">Create list</Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </Workspace>
  );
}
