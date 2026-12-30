import { and, asc, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import { printerMember, printerOwnership, todoList, todoTask } from "@/db/schema";
import { database } from "@/lib/database";
import { serviceOrigin } from "@/lib/environment";
import { printDocumentSchema, type PrintDocument, type PrintElement } from "@receipty/shared/print-document";
import { PrintDocumentRenderError, PrintDocumentTooLongError, slipFontPrints, unprintableTextRefusal } from "@/lib/print/render";
import { submitPrintJobAsMember, renderLongestSlip, type RenderedSlip, type SubmitPrintJobResult } from "@/lib/print/submit";
import { memberPrinters } from "./membership";
import { maximumListNameCharacters, maximumTagCharacters, maximumTaskCharacters, tagPattern } from "@receipty/shared/todo-limits";
import {
  groupTodoTasksByCategory,
  shouldGroupTodoTasks,
  sortTodoTasks,
  type TodoSortOrder,
} from "./todo-order";

// To-do lists. A personal list belongs to one person and stays theirs when they leave a printer.
// A shared list belongs to a printer, and whoever is at that printer now can read and change it.
// Every function checks access itself, with the caller passed in.

/** The lists a person may open: their own, and the shared lists of the printers they belong to now. */
function openableBy(userId: string) {
  return or(
    eq(todoList.ownerUserId, userId),
    exists(
      database()
        .select({ found: sql`1` })
        .from(printerMember)
        .innerJoin(printerOwnership, and(eq(printerOwnership.id, printerMember.periodId), isNull(printerOwnership.closedAt)))
        .where(and(eq(printerMember.periodId, todoList.ownershipPeriodId), eq(printerMember.userId, userId))),
    ),
  );
}

/** Task IDs on lists the person may open, for changes that name a task. */
const taskOnAnOpenableList = (userId: string, taskId: string) =>
  and(
    eq(todoTask.id, taskId),
    inArray(todoTask.listId, database().select({ id: todoList.id }).from(todoList).where(openableBy(userId))),
  );

export type TodoPrinter = { id: string; name: string; icon: string; color: string };
export type TodoListSummary = {
  id: string;
  name: string;
  /** The printer a shared list belongs to. Null for a personal list. */
  printer: TodoPrinter | null;
  taskCount: number;
  openTaskCount: number;
  /** The first two open tasks, in list order. */
  firstOpenTasks: string[];
};

/** Every list the person may open, personal lists first, with its counts and first open tasks. */
export async function listTodoLists(actor: { userId: string }): Promise<TodoListSummary[]> {
  const taskOnTheList = eq(todoTask.listId, todoList.id);
  const openTaskOnTheList = and(taskOnTheList, isNull(todoTask.completedAt));
  const lists = await database()
    .select({
      id: todoList.id,
      name: todoList.name,
      printerId: printerOwnership.id,
      printerName: printerOwnership.name,
      icon: printerOwnership.icon,
      color: printerOwnership.color,
      taskCount: sql<number>`(SELECT count(*) FROM ${todoTask} WHERE ${taskOnTheList})`.mapWith(Number),
      openTaskCount: sql<number>`(SELECT count(*) FROM ${todoTask} WHERE ${openTaskOnTheList})`.mapWith(Number),
      firstOpenTasks: sql<string[]>`array_to_json(ARRAY(SELECT ${todoTask.text} FROM ${todoTask} WHERE ${openTaskOnTheList} ORDER BY ${todoTask.createdAt}, ${todoTask.id} LIMIT 2))`,
    })
    .from(todoList)
    .leftJoin(printerOwnership, eq(printerOwnership.id, todoList.ownershipPeriodId))
    .where(openableBy(actor.userId))
    .orderBy(sql`${todoList.ownerUserId} IS NULL`, printerOwnership.name, todoList.name, todoList.id);
  return lists.map(({ printerId, printerName, icon, color, ...list }) => ({
    ...list,
    printer: printerId && printerName && icon && color ? { id: printerId, name: printerName, icon, color } : null,
  }));
}

/** Every list the person may open with all of its tasks, in two queries however many lists there are. */
export async function readAllTodoLists(actor: { userId: string }) {
  const lists = await listTodoLists(actor);
  if (!lists.length) return [];
  const tasks = await database()
    .select({
      listId: todoTask.listId,
      id: todoTask.id,
      text: todoTask.text,
      tag: todoTask.tag,
      completed: sql<boolean>`${todoTask.completedAt} IS NOT NULL`,
    })
    .from(todoTask)
    .where(inArray(todoTask.listId, lists.map((list) => list.id)))
    .orderBy(asc(todoTask.createdAt), asc(todoTask.id));
  return lists.map((list) => ({ ...list, tasks: tasks.filter((task) => task.listId === list.id) }));
}

/**
 * Starts a list for the person, or for one of their printers. Returns its ID, or why not: the name is
 * not valid, the printer cannot print it, or the person is not at that printer.
 */
export async function createTodoList(
  actor: { userId: string },
  name: string,
  sharedWithOwnershipPeriodId: string | null,
): Promise<{ listId: string } | { reason: string }> {
  const notCreated = { reason: "This list could not be created." };
  const listName = name.trim();
  if (!listName || listName.length > maximumListNameCharacters) return notCreated;
  const refusal = await unprintableTextRefusal(listName, "this name");
  if (refusal) return refusal;
  if (sharedWithOwnershipPeriodId && !(await memberPrinters(actor.userId, sharedWithOwnershipPeriodId)).length)
    return { reason: "You are no longer at that printer. Share the list with another, or keep it personal." };
  const [created] = await database()
    .insert(todoList)
    .values({
      name: listName,
      ownerUserId: sharedWithOwnershipPeriodId ? null : actor.userId,
      ownershipPeriodId: sharedWithOwnershipPeriodId,
    })
    .returning({ id: todoList.id });
  return { listId: created.id };
}

/** Renames a list the person may open. True when renamed, false when it is not theirs, or why the name will not do. */
export async function renameTodoList(actor: { userId: string }, listId: string, name: string): Promise<boolean | { reason: string }> {
  const listName = name.trim();
  if (!listName) return { reason: "Name the list." };
  if (listName.length > maximumListNameCharacters) return { reason: `Keep the name to ${maximumListNameCharacters} characters.` };
  const refusal = await unprintableTextRefusal(listName, "this name");
  if (refusal) return refusal;
  const renamed = await database()
    .update(todoList)
    .set({ name: listName })
    .where(and(eq(todoList.id, listId), openableBy(actor.userId)))
    .returning({ id: todoList.id });
  return renamed.length === 1;
}

/** Deletes a list and its tasks for everyone who could open it. False when it is not the person's to delete. */
export async function deleteTodoList(actor: { userId: string }, listId: string): Promise<boolean> {
  const deleted = await database()
    .delete(todoList)
    .where(and(eq(todoList.id, listId), openableBy(actor.userId)))
    .returning({ id: todoList.id });
  return deleted.length === 1;
}

/** `createdAt` keeps the database's microseconds, so a task restored by Undo returns to its exact place. */
export type TodoTask = { id: string; text: string; tag: string; completed: boolean; createdAt: string };
export const preciseInstantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
export type TodoListDetail = {
  id: string;
  name: string;
  printer: TodoPrinter | null;
  tasks: TodoTask[];
  /** Where the person can print the list: their own printers now, the list's printer first. */
  printers: TodoPrinter[];
};

/** One list with its tasks. Null when it does not exist or the person may not open it. */
export async function readTodoList(actor: { userId: string }, listId: string): Promise<TodoListDetail | null> {
  const [list] = await database()
    .select({ id: todoList.id, name: todoList.name, ownershipPeriodId: todoList.ownershipPeriodId })
    .from(todoList)
    .where(and(eq(todoList.id, listId), openableBy(actor.userId)));
  if (!list) return null;
  const [tasks, printers] = await Promise.all([
    database()
      .select({
        id: todoTask.id,
        text: todoTask.text,
        tag: todoTask.tag,
        completed: sql<boolean>`${todoTask.completedAt} IS NOT NULL`,
        createdAt: sql<string>`to_char(${todoTask.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(todoTask)
      .where(eq(todoTask.listId, listId))
      .orderBy(asc(todoTask.createdAt), asc(todoTask.id)),
    memberPrinters(actor.userId),
  ]);
  const own = printers.map(({ id, name, icon, color }) => ({ id, name, icon, color }));
  const printer = own.find((candidate) => candidate.id === list.ownershipPeriodId) ?? null;
  if (list.ownershipPeriodId && !printer) throw new Error(`Shared list ${listId} opened without its printer.`);
  return {
    id: list.id,
    name: list.name,
    printer,
    tasks,
    printers: printer ? [printer, ...own.filter((candidate) => candidate.id !== printer.id)] : own,
  };
}

const validTask = (task: { text: string; tag: string }) =>
  task.text.trim().length > 0 &&
  task.text.trim().length <= maximumTaskCharacters &&
  (task.tag === "" || (task.tag.length <= maximumTagCharacters && tagPattern.test(task.tag)));

/**
 * Refuses tasks with words the printer cannot print, naming the first such task, since an agent may add
 * many at once. A task prints with its tag, which may be in any alphabet.
 */
async function unprintableTaskRefusal(tasks: { text: string; tag: string }[]): Promise<{ reason: string } | null> {
  for (const task of tasks) {
    const refusal = await unprintableTextRefusal(`${task.text} ${task.tag}`, `the task “${task.text}”`);
    if (refusal) return refusal;
  }
  return null;
}

/**
 * Adds tasks in order. True when added. False when the person may not change the list or a task is
 * invalid. A refusal when the printer cannot print a task.
 */
export async function addTodoTasks(
  actor: { userId: string },
  listId: string,
  tasks: { text: string; tag: string }[],
): Promise<boolean | { reason: string }> {
  if (!tasks.length || tasks.length > 50 || !tasks.every(validTask)) return false;
  const refusal = await unprintableTaskRefusal(tasks);
  if (refusal) return refusal;
  const [list] = await database()
    .select({ id: todoList.id })
    .from(todoList)
    .where(and(eq(todoList.id, listId), openableBy(actor.userId)));
  if (!list) return false;
  await database()
    .insert(todoTask)
    .values(
      tasks.map((task, index) => ({
        listId,
        text: task.text.trim(),
        tag: task.tag,
        // One microsecond apart, so tasks added together keep the order they were written in.
        createdAt: sql`now() + make_interval(secs => ${index} / 1000000.0)`,
      })),
    );
  return true;
}

/** Changes a task's words and tag. True when changed. False when not openable, or a refusal when invalid or unprintable. */
export async function updateTodoTask(
  actor: { userId: string },
  taskId: string,
  task: { text: string; tag: string },
): Promise<boolean | { reason: string }> {
  const trimmedText = task.text.trim();
  if (!trimmedText) return { reason: "Write a task." };
  if (trimmedText.length > maximumTaskCharacters)
    return { reason: `Keep the task to ${maximumTaskCharacters} characters.` };
  if (task.tag.length > maximumTagCharacters)
    return { reason: `Keep the tag to ${maximumTagCharacters} characters.` };
  if (task.tag !== "" && !tagPattern.test(task.tag))
    return { reason: "Tags can use letters, numbers, - and _ with no spaces." };
  const refusal = await unprintableTaskRefusal([{ text: trimmedText, tag: task.tag }]);
  if (refusal) return refusal;
  const updated = await database()
    .update(todoTask)
    .set({ text: trimmedText, tag: task.tag })
    .where(taskOnAnOpenableList(actor.userId, taskId))
    .returning({ id: todoTask.id });
  return updated.length === 1;
}

export async function setTodoTaskCompleted(actor: { userId: string }, taskId: string, completed: boolean) {
  const updated = await database()
    .update(todoTask)
    .set({ completedAt: completed ? sql`now()` : null })
    .where(taskOnAnOpenableList(actor.userId, taskId))
    .returning({ id: todoTask.id });
  return updated.length === 1;
}

export async function deleteTodoTask(actor: { userId: string }, taskId: string) {
  const deleted = await database()
    .delete(todoTask)
    .where(taskOnAnOpenableList(actor.userId, taskId))
    .returning({ id: todoTask.id });
  return deleted.length === 1;
}

function isValidPreciseInstant(value: string): boolean {
  if (!preciseInstantPattern.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 19) === value.slice(0, 19);
}

/**
 * Puts a deleted task back where it was, for Undo. Its words come from the browser again, so their
 * shape, timestamp and printability are checked as when added.
 */
export async function restoreTodoTask(actor: { userId: string }, listId: string, task: TodoTask): Promise<boolean> {
  if (!validTask(task) || !isValidPreciseInstant(task.createdAt)) return false;
  if (await unprintableTextRefusal(`${task.text} ${task.tag}`, "this task")) return false;
  const [list] = await database()
    .select({ id: todoList.id })
    .from(todoList)
    .where(and(eq(todoList.id, listId), openableBy(actor.userId)));
  if (!list) return false;
  await database()
    .insert(todoTask)
    .values({
      id: task.id,
      listId,
      text: task.text.trim(),
      tag: task.tag,
      completedAt: task.completed ? sql`now()` : null,
      createdAt: sql`${task.createdAt}::timestamptz`,
    })
    .onConflictDoNothing();
  return true;
}

export type TodoPrintSelection = {
  tag: string;
  includeCompleted: boolean;
  sort: TodoSortOrder;
};

function flatChecklistElement(tasks: readonly TodoTask[], filterTag: string): PrintElement {
  return {
    type: "list",
    style: "checkbox",
    items: tasks.map((task) => ({
      text: task.text + (!filterTag && task.tag ? ` · #${task.tag}` : ""),
      done: task.completed,
    })),
  };
}

/**
 * The list as a checklist matching how it is displayed (sorted, grouped by category when sorted by
 * category without a single-tag filter, and with Completed in a trailing flat section when shown).
 */
export function listDocument(
  list: { id: string; name: string; printer: { name: string } | null },
  tasks: readonly TodoTask[],
  printedCount: number,
  selection: TodoPrintSelection,
  origin = serviceOrigin(),
): PrintDocument {
  const scope = list.printer ? `Shared list · ${list.printer.name}` : "Personal list";
  const openTasks = sortTodoTasks(
    tasks.filter((task) => !task.completed),
    selection.sort,
  );
  const completedTasks = selection.includeCompleted
    ? sortTodoTasks(
        tasks.filter((task) => task.completed),
        selection.sort,
      )
    : [];
  const totalTasks = openTasks.length + completedTasks.length;
  const clampedCount = Math.max(0, Math.min(printedCount, totalTasks));
  const printedOpen = openTasks.slice(0, clampedCount);
  const printedCompleted = completedTasks.slice(0, Math.max(0, clampedCount - printedOpen.length));
  const omitted = totalTasks - printedOpen.length - printedCompleted.length;

  const elements: PrintElement[] = [
    { type: "heading", text: list.name },
    { type: "caption", text: selection.tag ? `${scope} · #${selection.tag}` : scope },
    { type: "divider" },
  ];

  if (printedOpen.length > 0) {
    if (shouldGroupTodoTasks(printedOpen, selection.sort, selection.tag)) {
      for (const group of groupTodoTasksByCategory(printedOpen)) {
        elements.push({
          type: "stack",
          style: "plain",
          children: [
            { type: "tag", style: "outline", text: group.label },
            {
              type: "list",
              style: "checkbox",
              items: group.tasks.map((task) => ({ text: task.text, done: task.completed })),
            },
          ],
        });
      }
    } else {
      elements.push(flatChecklistElement(printedOpen, selection.tag));
    }
  }

  if (printedCompleted.length > 0) {
    if (printedOpen.length > 0) elements.push({ type: "divider" });
    elements.push({ type: "heading", size: "small", text: "Completed" });
    elements.push(flatChecklistElement(printedCompleted, selection.tag));
  }

  if (omitted > 0) elements.push({ type: "caption", text: `And ${omitted} more.` });
  elements.push({ type: "qr", href: `${origin}/todo/${list.id}`, label: "Open live list" });

  return { version: 1, theme: "message", elements };
}

/** Largest prefix of `tasks` whose rendered document stays within `printDocumentSchema` limits. */
export function maximumPrintableTodoTaskCount(
  list: { id: string; name: string; printer: { name: string } | null },
  tasks: readonly TodoTask[],
  selection: TodoPrintSelection,
  origin = serviceOrigin(),
): number {
  let low = 0;
  let high = tasks.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (printDocumentSchema.safeParse(listDocument(list, tasks, mid, selection, origin)).success) low = mid;
    else high = mid - 1;
  }
  return low;
}

export type PrintTodoListResult = { outcome: "printed"; taskCount: number } | { outcome: "refused"; reason: string };

/**
 * Why a list cannot print, when words saved before they were checked hold characters the slip font
 * lacks. Null when none of its words is at fault.
 */
async function unprintableListReason(list: TodoListDetail, tasks: TodoTask[]): Promise<string | null> {
  for (const task of tasks)
    if (!(await slipFontPrints(`${task.text} ${task.tag}`)))
      return `The printer can’t print some characters in “${task.text}”. Edit that task, then print again.`;
  if (!(await slipFontPrints(list.name)))
    return "The printer can’t print some characters in this list’s name. Rename the list, then print again.";
  if (list.printer && !(await slipFontPrints(list.printer.name)))
    return "The printer can’t print some characters in its own name. Rename it in Printer settings, then print again.";
  return null;
}

/**
 * Prints the list's open tasks, or every task, optionally only those with one tag, matching the
 * active display sort and category grouping. The tasks come from the database at the moment of printing.
 */
export async function printTodoList(
  actor: { userId: string },
  listId: string,
  ownershipPeriodId: string,
  selection: TodoPrintSelection,
  idempotencyKey: string,
): Promise<PrintTodoListResult> {
  const list = await readTodoList(actor, listId);
  if (!list) return { outcome: "refused", reason: "This list is private or you no longer belong to its printer." };
  const tasks = list.tasks.filter(
    (task) => (selection.includeCompleted || !task.completed) && (!selection.tag || task.tag === selection.tag),
  );
  if (!tasks.length) return { outcome: "refused", reason: "There are no tasks to print." };
  let slip: RenderedSlip;
  try {
    const listedCount = maximumPrintableTodoTaskCount(list, tasks, selection);
    slip = await renderLongestSlip(listedCount, (count) => listDocument(list, tasks, count, selection));
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError) || error instanceof PrintDocumentTooLongError) throw error;
    const reason = await unprintableListReason(list, tasks);
    if (!reason) throw error;
    return { outcome: "refused", reason };
  }
  const result: SubmitPrintJobResult | null = await submitPrintJobAsMember(actor, ownershipPeriodId, { ...slip, idempotencyKey });
  if (!result) return { outcome: "refused", reason: "You are no longer at that printer." };
  if (result.outcome === "idempotency_key_reused") return { outcome: "refused", reason: "This list changed. Print again." };
  return { outcome: "printed", taskCount: tasks.length };
}
