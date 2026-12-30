"use client";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import {
  ArrowUp,
  Check,
  ChevronRight,
  Ellipsis,
  ListFilter,
  LockKeyhole,
  Pencil,
  Plus,
  Printer as PrintIcon,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Choice, StatusLine } from "./common";
import { PrinterName } from "./identity";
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
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  addTodoTasksAction,
  createTodoListAction,
  deleteTodoListAction,
  deleteTodoTaskAction,
  printTodoListAction,
  renameTodoListAction,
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
  tagPattern,
} from "@receipty/shared/todo-limits";
import {
  compareTodoTags,
  groupTodoTasksByCategory,
  isTodoSortOrder,
  shouldGroupTodoTasks,
  sortTodoTasks,
  type TodoSortOrder,
} from "@/lib/household/todo-order";
import type { TodoListDetail, TodoTask } from "@/lib/household/todos";
import { activeTagTokenAtCursor, replaceActiveTagToken } from "./todo-tag-cursor";
import { useOperation } from "./use-operation";
import { PageHeader } from "./page-frame";

type TodoTagSummary = {
  tag: string;
  totalCount: number;
  openCount: number;
};

function summarizeTodoTags(tasks: readonly { tag: string; completed: boolean }[]): TodoTagSummary[] {
  const countsByTag = new Map<string, TodoTagSummary>();
  for (const task of tasks) {
    if (!task.tag) continue;
    const summary = countsByTag.get(task.tag) ?? { tag: task.tag, totalCount: 0, openCount: 0 };
    summary.totalCount += 1;
    if (!task.completed) summary.openCount += 1;
    countsByTag.set(task.tag, summary);
  }
  return [...countsByTag.values()].sort((first, second) => compareTodoTags(first.tag, second.tag));
}

function rankTodoTagSuggestions(tags: readonly TodoTagSummary[], query: string): TodoTagSummary[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return [...tags];
  const prefixMatches: TodoTagSummary[] = [];
  const substringMatches: TodoTagSummary[] = [];
  for (const summary of tags) {
    const lowerTag = summary.tag.toLowerCase();
    if (lowerTag.startsWith(normalizedQuery)) prefixMatches.push(summary);
    else if (lowerTag.includes(normalizedQuery)) substringMatches.push(summary);
  }
  return [...prefixMatches, ...substringMatches];
}

const sortOptions: readonly { value: TodoSortOrder; label: string; ariaLabel: string }[] = [
  { value: "created", label: "Date created", ariaLabel: "Sort by date created" },
  { value: "alphabetical", label: "A–Z", ariaLabel: "Sort alphabetically" },
  { value: "category", label: "Category", ariaLabel: "Sort by category" },
];

/** A personal list is the person's own. A shared list belongs to one of their printers. */
export function NewTodoListDialog({ printers }: { printers: { id: string; name: string }[] }) {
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
              if (!name.trim()) throw new Error("Name the list.");
              // The new list opens, so an answer here is the reason it could not be made.
              const refusal = await createTodoListAction(name, owner === "personal" ? null : owner);
              throw new Error(refusal.reason);
            });
          }}
        >
          <label className="field">
            List name
            <Input
              name="listName"
              autoComplete="off"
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
          <Button type="submit" pending={pending}>
            Create list
          </Button>
          {feedback}
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Rename and Delete for a list, behind the menu in its header. */
function TodoListMenu({ list }: { list: TodoListDetail }) {
  const [openDialog, setOpenDialog] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(list.name);
  const rename = useOperation();
  const remove = useOperation();
  const taskCount = list.tasks.length === 1 ? "Its task goes too" : `Its ${list.tasks.length} tasks go too`;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="List options" title="List options" />}>
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={() => {
              setName(list.name);
              setOpenDialog("rename");
            }}
          >
            <Pencil aria-hidden="true" />
            Rename list
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setOpenDialog("delete")}>
            <Trash2 aria-hidden="true" />
            Delete list
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={openDialog === "rename"} onOpenChange={(open) => setOpenDialog(open ? "rename" : null)}>
        <DialogContent className="form-dialog" showCloseButton>
          <DialogTitle>Rename list</DialogTitle>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              rename.run(async () => {
                if (!name.trim()) throw new Error("Name the list.");
                const result = await renameTodoListAction(list.id, name);
                if (result.outcome === "refused") throw new Error(result.reason);
                setOpenDialog(null);
              });
            }}
          >
            <label className="field">
              List name
              <Input
                name="listName"
                autoComplete="off"
                required
                maxLength={maximumListNameCharacters}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <Button type="submit" pending={rename.pending}>
              Save name
            </Button>
            {rename.feedback}
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={openDialog === "delete"} onOpenChange={(open) => setOpenDialog(open ? "delete" : null)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete {list.name}?</DialogTitle>
            <DialogDescription>
              {list.printer
                ? `${taskCount}, for everyone at ${list.printer.name}. This can’t be undone.`
                : `${taskCount}. This can’t be undone.`}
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
                  // Deleting opens the to-do index, so reaching this line means the list was not deleted.
                  const refusal = await deleteTodoListAction(list.id);
                  throw new Error(refusal.reason);
                })
              }
            >
              Delete list
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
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
      return [...tasks, change.task].sort((first, second) => {
        if (!first.createdAt && second.createdAt) return 1;
        if (first.createdAt && !second.createdAt) return -1;
        return first.createdAt.localeCompare(second.createdAt) || first.id.localeCompare(second.id);
      });
  }
}

type Undoable = { message: string; change: TaskChange; save: () => Promise<TodoChangeResult> };

function EditTaskForm({
  task,
  existingTags,
  onSave,
  onDelete,
}: {
  task: TodoTask;
  existingTags: readonly TodoTagSummary[];
  onSave: (text: string, tag: string) => void;
  onDelete: () => void;
}) {
  const [taskText, setTaskText] = useState(task.text);
  const [taskTag, setTaskTag] = useState(task.tag);
  const [hasTypedTag, setHasTypedTag] = useState(false);
  const [validationError, setValidationError] = useState<{ field: "text" | "tag"; message: string } | null>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);

  const normalizedTag = taskTag.trim();
  const tagSuggestions = hasTypedTag && normalizedTag ? rankTodoTagSuggestions(existingTags, normalizedTag) : existingTags;

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmedText = taskText.trim();
        if (!trimmedText) {
          setValidationError({ field: "text", message: "Write a task." });
          return;
        }
        if (normalizedTag && !tagPattern.test(normalizedTag)) {
          setValidationError({ field: "tag", message: "Tags can use letters, numbers, - and _ with no spaces." });
          tagInputRef.current?.focus();
          return;
        }
        onSave(trimmedText, normalizedTag);
      }}
    >
      <label className="field">
        Task
        <Input
          name="taskText"
          autoComplete="off"
          required
          maxLength={maximumTaskCharacters}
          value={taskText}
          aria-invalid={validationError?.field === "text" || undefined}
          onChange={(event) => {
            setTaskText(event.target.value);
            if (validationError) setValidationError(null);
          }}
        />
      </label>
      <div className="field">
        <label htmlFor="edit-task-tag">Tag</label>
        <div className="tag-input-shell">
          <span className="tag-input-hash" aria-hidden="true">
            #
          </span>
          <Input
            ref={tagInputRef}
            id="edit-task-tag"
            name="taskTag"
            autoComplete="off"
            maxLength={maximumTagCharacters}
            placeholder="errands…"
            value={taskTag}
            aria-invalid={validationError?.field === "tag" || undefined}
            onChange={(event) => {
              setTaskTag(event.target.value.replace(/^#+/, ""));
              setHasTypedTag(true);
              if (validationError) setValidationError(null);
            }}
          />
          {taskTag && (
            <button
              type="button"
              className="tag-input-clear"
              aria-label="Clear tag"
              onClick={() => {
                setTaskTag("");
                setHasTypedTag(false);
                setValidationError(null);
                tagInputRef.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {tagSuggestions.length > 0 && (
          <div className="edit-tag-suggestions" role="group" aria-label="Existing tags">
            {tagSuggestions.map((summary) => (
              <button
                key={summary.tag}
                type="button"
                className="edit-tag-pill"
                aria-pressed={normalizedTag === summary.tag}
                onClick={() => {
                  setTaskTag(summary.tag);
                  setHasTypedTag(false);
                  setValidationError(null);
                  tagInputRef.current?.focus();
                }}
              >
                <span aria-hidden="true">#</span>
                {summary.tag}
              </button>
            ))}
          </div>
        )}
      </div>
      {validationError && (
        <p className="error" role="alert">
          {validationError.message}
        </p>
      )}
      <div className="edit-task-actions">
        <Button type="button" variant="ghost" aria-label="Delete task" onClick={onDelete}>
          <Trash2 aria-hidden="true" />
          Delete
        </Button>
        <Button type="submit">Save task</Button>
      </div>
    </form>
  );
}

/** A list's tasks. Changes show at once and are saved in the background. */
export function TodoListEditor({ list }: { list: TodoListDetail }) {
  const [tasks, showChange] = useOptimistic(list.tasks, applyChange);
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [composerCursor, setComposerCursor] = useState({ start: 0, end: 0 });
  const [composerFocused, setComposerFocused] = useState(false);
  const [highlightedSuggestionIndex, setHighlightedSuggestionIndex] = useState(-1);
  const [dismissedTagTokenKey, setDismissedTagTokenKey] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<TodoSortOrder>("created");
  const [selectedTag, setSelectedTag] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [editing, setEditing] = useState<TodoTask>();
  const [undo, setUndo] = useState<Undoable>();
  const [printerId, setPrinterId] = useState(list.printers[0]?.id ?? "");
  const [printingList, setPrintingList] = useState(false);
  const capture = useRef<HTMLTextAreaElement>(null);
  const suggestAnchor = useRef<HTMLDivElement>(null);
  const focusAfterEdit = useRef<HTMLElement | null>(null);

  const allTagSummaries = summarizeTodoTags(tasks);
  const filterableTagSummaries = allTagSummaries.filter(
    (summary) => showCompleted || summary.openCount > 0 || summary.tag === selectedTag,
  );
  const filter = filterableTagSummaries.some((summary) => summary.tag === selectedTag) ? selectedTag : "";
  const filtered = tasks.filter((task) => !filter || task.tag === filter);
  const open = sortTodoTasks(
    filtered.filter((task) => !task.completed),
    sortOrder,
  );
  const completed = sortTodoTasks(
    filtered.filter((task) => task.completed),
    sortOrder,
  );
  const groupedOpen = shouldGroupTodoTasks(open, sortOrder, filter);
  const openGroups = groupedOpen ? groupTodoTasksByCategory(open) : [];
  const onPaper = showCompleted ? [...open, ...completed] : open;
  const printer = list.printers.find((candidate) => candidate.id === printerId);
  const lines = draft
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const activeTagToken = composerFocused
    ? activeTagTokenAtCursor(draft, composerCursor.start, composerCursor.end)
    : null;
  const activeTagTokenKey = activeTagToken ? `${activeTagToken.tokenStart}:${activeTagToken.query}` : null;
  const candidateTagSuggestions =
    activeTagToken && activeTagTokenKey !== dismissedTagTokenKey
      ? rankTodoTagSuggestions(allTagSummaries, activeTagToken.query)
      : [];
  const tagSuggestions =
    candidateTagSuggestions.length === 1 && activeTagToken && candidateTagSuggestions[0].tag === activeTagToken.query
      ? []
      : candidateTagSuggestions;
  const suggestionsOpen = tagSuggestions.length > 0;
  const activeSuggestionIndex =
    highlightedSuggestionIndex >= 0 && highlightedSuggestionIndex < tagSuggestions.length
      ? highlightedSuggestionIndex
      : -1;

  function syncComposerCursor(textarea: HTMLTextAreaElement) {
    setComposerCursor({ start: textarea.selectionStart, end: textarea.selectionEnd });
  }

  function acceptTagSuggestion(tag: string) {
    if (!activeTagToken) return;
    const replaced = replaceActiveTagToken(draft, activeTagToken, tag);
    setDraft(replaced.value);
    setComposerCursor({ start: replaced.cursor, end: replaced.cursor });
    setHighlightedSuggestionIndex(-1);
    setDismissedTagTokenKey(`${activeTagToken.tokenStart}:${tag}`);
    window.requestAnimationFrame(() => {
      const textarea = capture.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(replaced.cursor, replaced.cursor);
    });
  }

  function save(change: TaskChange, persist: () => Promise<TodoChangeResult>, undoable?: Undoable) {
    setStatus("");
    setError("");
    setUndo(undefined);
    startTransition(async () => {
      showChange(change);
      // A change that fails is shown here. Its optimistic version leaves when the transition ends.
      try {
        const result = await persist();
        if (result.outcome === "refused") setError(result.reason);
        else if (undoable) setUndo(undoable);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "This change was not saved. Try again.");
      }
    });
  }

  /** The control to carry on from when a task leaves the list it is shown in: the task beside it, or the task box. */
  function besideTask(task: TodoTask) {
    const siblings = task.completed ? completed : open;
    const index = siblings.findIndex((candidate) => candidate.id === task.id);
    const beside = siblings[index + 1] ?? siblings[index - 1];
    return beside ? document.getElementById("task-" + beside.id) : capture.current;
  }

  function addTasks() {
    if (!lines.length) {
      setError("Write a task first.");
      capture.current?.focus();
      return;
    }
    const added = lines.map((line) => parseTaskLine(line, filter));
    if (added.some((task) => task.text.length > maximumTaskCharacters || task.tag.length > maximumTagCharacters)) {
      setError(`Keep each task under ${maximumTaskCharacters} characters and each tag under ${maximumTagCharacters}.`);
      return;
    }
    // Tasks from two quick adds are on screen together before either is saved, so each needs its own key.
    // Leaving createdAt empty keeps optimistic rows appended in paste order regardless of phone clock skew.
    const shown = added.map((task) => ({
      ...task,
      id: `adding-${crypto.randomUUID()}`,
      completed: false,
      createdAt: "",
    }));
    save({ kind: "add", tasks: shown }, () => addTodoTasksAction(list.id, added));
    if (filter && added.some((task) => task.tag !== filter)) setSelectedTag("");
    setDraft("");
    setComposerCursor({ start: 0, end: 0 });
    setHighlightedSuggestionIndex(-1);
    setDismissedTagTokenKey(null);
    capture.current?.focus();
  }

  function toggle(task: TodoTask, checkbox: HTMLInputElement) {
    // A ticked task leaves the list it is in. Someone on a keyboard carries on from the task beside it.
    if (checkbox.matches(":focus-visible")) besideTask(task)?.focus();
    const completed = !task.completed;
    save({ kind: "set-completed", taskId: task.id, completed }, () => setTodoTaskCompletedAction(task.id, completed), {
      message: completed ? "Task completed" : "Task reopened",
      change: { kind: "set-completed", taskId: task.id, completed: task.completed },
      save: () => setTodoTaskCompletedAction(task.id, task.completed),
    });
  }

  function remove(task: TodoTask) {
    // The dialog would return focus to the task's Edit button, which leaves with the task.
    focusAfterEdit.current = besideTask(task);
    setEditing(undefined);
    save({ kind: "delete", taskId: task.id }, () => deleteTodoTaskAction(task.id), {
      message: "Task deleted",
      change: { kind: "restore", task },
      save: () => restoreTodoTaskAction(list.id, task),
    });
  }

  async function printList() {
    if (!printer) return;
    setStatus("");
    setError("");
    setPrintingList(true);
    try {
      const result = await printTodoListAction(
        list.id,
        printer.id,
        { tag: filter, includeCompleted: showCompleted, sort: sortOrder },
        crypto.randomUUID(),
      );
      if (result.outcome === "printed") setStatus(`List sent to ${printer.name}.`);
      else setError(result.reason);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This list could not be printed. Try again.");
    } finally {
      setPrintingList(false);
    }
  }

  function row(task: TodoTask, showTag: boolean) {
    // A task being added has no ID on the server yet.
    const saving = task.id.startsWith("adding-");
    return (
      <li key={task.id} className="task-row" data-completed={task.completed}>
        <label className="task-check">
          <input
            id={"task-" + task.id}
            type="checkbox"
            checked={task.completed}
            aria-label={task.text}
            disabled={saving}
            onChange={(event) => toggle(task, event.currentTarget)}
          />
          <span aria-hidden="true">{task.completed && <Check />}</span>
        </label>
        <button className="task-title" type="button" aria-label={"Edit " + task.text} disabled={saving} onClick={() => setEditing(task)}>
          <span>{task.text}</span>
          {showTag && task.tag && <small>#{task.tag}</small>}
        </button>
      </li>
    );
  }

  const captureHint =
    lines.length > 1
      ? `${lines.length} tasks to add`
      : filter
        ? `Adding to #${filter} · end with #tag to override`
        : "One task per line · end with #tag";

  return (
    <>
      <PageHeader
        title={list.name}
        back={{ display: "label", to: { href: "/todo", parent: "To-do" } }}
        action={<TodoListMenu list={list} />}
      />
      <div className="content todo-content task-scroll">
        <div className="list-tools">
          <span className="list-scope">
            {list.printer ? (
              <>
                <Users aria-hidden="true" /> Shared · <PrinterName name={list.printer.name} />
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
            pending={printingList}
            disabled={!onPaper.length || !printer}
            onClick={() => void printList()}
          >
            <PrintIcon aria-hidden="true" />
            Print list
          </Button>
        </div>
        <section aria-label="Tasks">
          <div className="task-controls" data-grouped={groupedOpen ? "true" : undefined}>
            <div className="task-summary">
              <h2>{open.length} open</h2>
              {filterableTagSummaries.length > 0 && (
                <label className="tag-filter">
                  <ListFilter aria-hidden="true" />
                  <NativeSelect
                    name="tagFilter"
                    aria-label="Filter by tag"
                    value={filter}
                    onChange={(event) => setSelectedTag(event.target.value)}
                  >
                    <option value="">All tags</option>
                    {filterableTagSummaries.map((summary) => (
                      <option key={summary.tag} value={summary.tag}>
                        #{summary.tag}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )}
            </div>
            <RadioGroup
              className="sort-control"
              aria-label="Sort tasks"
              value={sortOrder}
              onValueChange={(nextValue) => {
                if (isTodoSortOrder(nextValue)) setSortOrder(nextValue);
              }}
            >
              {sortOptions.map((option) => (
                <Radio.Root
                  key={option.value}
                  value={option.value}
                  className="sort-option"
                  aria-label={option.ariaLabel}
                >
                  {option.label}
                </Radio.Root>
              ))}
            </RadioGroup>
          </div>
          {open.length ? (
            groupedOpen ? (
              <div className="task-groups">
                {openGroups.map((group) => (
                  <section className="task-group" key={group.label}>
                    <header className="task-group-header">
                      <h3>{group.label}</h3>
                      <span className="task-group-count">{group.tasks.length}</span>
                    </header>
                    <ul className="task-list">{group.tasks.map((task) => row(task, false))}</ul>
                  </section>
                ))}
              </div>
            ) : (
              <ul className="task-list">{open.map((task) => row(task, !filter))}</ul>
            )
          ) : (
            <p className="task-empty">{completed.length ? "All checked off." : "Add your first task below."}</p>
          )}
        </section>
        {completed.length > 0 && (
          <div className="completed-tasks">
            <button type="button" aria-expanded={showCompleted} onClick={() => setShowCompleted(!showCompleted)}>
              <ChevronRight aria-hidden="true" /> Completed <span>{completed.length}</span>
            </button>
            {showCompleted && <ul className="task-list">{completed.map((task) => row(task, !filter))}</ul>}
          </div>
        )}
        {!list.printers.length && <p className="text-meta">Join a printer to print this list.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <StatusLine message={status} />
      </div>
      <div className="composer-dock task-dock">
        <span className="sr-only" role="status">
          {undo?.message}
        </span>
        {undo && (
          <div className="undo-row">
            <span aria-hidden="true">{undo.message}</span>
            <button type="button" onClick={() => save(undo.change, undo.save)}>
              Undo
            </button>
          </div>
        )}
        <div className="task-suggest-anchor" ref={suggestAnchor}>
          {suggestionsOpen && (
            <div className="task-suggest-popover" id="task-tag-suggestions" role="listbox" aria-label="Tag suggestions">
              {tagSuggestions.map((summary, index) => (
                <button
                  key={summary.tag}
                  id={`task-tag-option-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === activeSuggestionIndex}
                  className="task-suggest-item"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => acceptTagSuggestion(summary.tag)}
                >
                  <span>
                    <span className="task-suggest-hash" aria-hidden="true">
                      #
                    </span>
                    {summary.tag}
                  </span>
                  <span className="task-suggest-count">{summary.totalCount}</span>
                </button>
              ))}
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
              aria-autocomplete="list"
              aria-controls={suggestionsOpen ? "task-tag-suggestions" : undefined}
              aria-activedescendant={
                suggestionsOpen && activeSuggestionIndex >= 0 ? `task-tag-option-${activeSuggestionIndex}` : undefined
              }
              name="task"
              rows={1}
              autoComplete="off"
              enterKeyHint="done"
              placeholder="Add a task…"
              value={draft}
              onFocus={(event) => {
                setComposerFocused(true);
                syncComposerCursor(event.currentTarget);
              }}
              onBlur={(event) => {
                const nextFocusTarget = event.relatedTarget;
                if (nextFocusTarget instanceof Node && suggestAnchor.current?.contains(nextFocusTarget)) return;
                setComposerFocused(false);
                setHighlightedSuggestionIndex(-1);
              }}
              onSelect={(event) => syncComposerCursor(event.currentTarget)}
              onChange={(event) => {
                setDraft(event.target.value);
                syncComposerCursor(event.currentTarget);
                setHighlightedSuggestionIndex(-1);
                setDismissedTagTokenKey(null);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (suggestionsOpen) {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setHighlightedSuggestionIndex((current) =>
                      current < 0 || current >= tagSuggestions.length - 1 ? 0 : current + 1,
                    );
                    return;
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setHighlightedSuggestionIndex((current) =>
                      current <= 0 ? tagSuggestions.length - 1 : current - 1,
                    );
                    return;
                  }
                  if (event.key === "Tab" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
                    event.preventDefault();
                    const picked = tagSuggestions[activeSuggestionIndex >= 0 ? activeSuggestionIndex : 0];
                    if (picked) acceptTagSuggestion(picked.tag);
                    return;
                  }
                  if (event.key === "Enter" && !event.shiftKey && activeSuggestionIndex >= 0) {
                    event.preventDefault();
                    acceptTagSuggestion(tagSuggestions[activeSuggestionIndex].tag);
                    return;
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setDismissedTagTokenKey(activeTagTokenKey);
                    setHighlightedSuggestionIndex(-1);
                    return;
                  }
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  addTasks();
                }
              }}
            />
            <Button
              size="icon"
              type="submit"
              aria-label={lines.length > 1 ? "Add " + lines.length + " tasks" : "Add task"}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
          </form>
        </div>
        <p className="capture-hint" id="task-capture-hint">
          {captureHint}
        </p>
      </div>
      <Dialog
        open={!!editing}
        onOpenChange={(isOpen) => {
          if (!isOpen) setEditing(undefined);
        }}
      >
        {editing && (
          <DialogContent
            className="form-dialog"
            showCloseButton
            finalFocus={() => {
              const deletedTaskNeighbor = focusAfterEdit.current;
              focusAfterEdit.current = null;
              return deletedTaskNeighbor ?? true;
            }}
          >
            <DialogTitle>Edit task</DialogTitle>
            <EditTaskForm
              key={editing.id}
              task={editing}
              existingTags={allTagSummaries}
              onSave={(text, tag) => {
                save({ kind: "update", taskId: editing.id, text, tag }, () =>
                  updateTodoTaskAction(editing.id, { text, tag }),
                );
                if (filter && tag !== filter) setSelectedTag("");
                setEditing(undefined);
              }}
              onDelete={() => remove(editing)}
            />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
