"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { fullModeMember } from "./session";
import { isUuid } from "@/lib/uuid";
import {
  addTodoTasks,
  createTodoList,
  deleteTodoList,
  deleteTodoTask,
  printTodoList,
  renameTodoList,
  restoreTodoTask,
  setTodoTaskCompleted,
  updateTodoTask,
  type PrintTodoListResult,
  type TodoPrintSelection,
  type TodoTask,
} from "./todos";
import { isTodoSortOrder } from "./todo-order";

// To-dos are part of full mode. Every action acts as the signed-in person, and each change
// refreshes the page it came from.

export type TodoChangeResult = { outcome: "saved" } | { outcome: "refused"; reason: string };

const isText = (value: unknown, maximumLength: number): value is string =>
  typeof value === "string" && value.length <= maximumLength;
const isTask = (task: { text: string; tag: string }) => isText(task?.text, 1000) && isText(task?.tag, 100);
const refused = (reason: string) => ({ outcome: "refused", reason }) as const;
const notAllowed = refused("This list is private or you no longer belong to its printer.");

/** Runs one change as the signed-in person, then refreshes the page. A change may refuse with a reason to show. */
async function change(apply: (member: { userId: string }) => Promise<boolean | { reason: string }>): Promise<TodoChangeResult> {
  const member = await fullModeMember();
  if (!member) return refused("Sign in again to change this list.");
  const applied = await apply(member);
  if (applied === false) return notAllowed;
  if (applied !== true) return refused(applied.reason);
  refresh();
  return { outcome: "saved" };
}

/**
 * Starts a personal list, or a list shared with one of the person's printers, then opens it. Returns
 * only when the list could not be made, with why.
 */
export async function createTodoListAction(name: string, sharedWithPrinterId: string | null): Promise<{ reason: string }> {
  const member = await fullModeMember();
  if (!member || !isText(name, 1000) || (sharedWithPrinterId !== null && !isUuid(sharedWithPrinterId)))
    return { reason: "This list could not be created." };
  const created = await createTodoList(member, name, sharedWithPrinterId);
  if ("reason" in created) return created;
  refresh();
  redirect("/todo/" + created.listId);
}

export async function renameTodoListAction(listId: string, name: string) {
  if (!isUuid(listId) || !isText(name, 1000)) return notAllowed;
  return change((member) => renameTodoList(member, listId, name));
}

/** Deletes the list, then opens the to-do index. Returns only when the list could not be deleted. */
export async function deleteTodoListAction(listId: string): Promise<{ reason: string }> {
  const member = await fullModeMember();
  if (!member) return { reason: "Sign in again to delete this list." };
  if (!isUuid(listId) || !(await deleteTodoList(member, listId))) return { reason: notAllowed.reason };
  refresh();
  redirect("/todo");
}

export async function addTodoTasksAction(listId: string, tasks: { text: string; tag: string }[]) {
  if (!isUuid(listId) || !Array.isArray(tasks) || !tasks.every(isTask)) return notAllowed;
  return change((member) => addTodoTasks(member, listId, tasks));
}

export async function updateTodoTaskAction(taskId: string, task: { text: string; tag: string }) {
  if (!isUuid(taskId) || !isTask(task)) return notAllowed;
  return change((member) => updateTodoTask(member, taskId, task));
}

export async function setTodoTaskCompletedAction(taskId: string, completed: boolean) {
  if (!isUuid(taskId) || typeof completed !== "boolean") return notAllowed;
  return change((member) => setTodoTaskCompleted(member, taskId, completed));
}

export async function deleteTodoTaskAction(taskId: string) {
  if (!isUuid(taskId)) return notAllowed;
  return change((member) => deleteTodoTask(member, taskId));
}

export async function restoreTodoTaskAction(listId: string, task: TodoTask) {
  if (!isUuid(listId) || !isUuid(task?.id) || !isTask(task) || typeof task.completed !== "boolean") return notAllowed;
  return change((member) => restoreTodoTask(member, listId, task));
}

/** Prints the list on one of the person's printers. */
export async function printTodoListAction(
  listId: string,
  printerId: string,
  selection: TodoPrintSelection,
  idempotencyKey: string,
): Promise<PrintTodoListResult> {
  if (!isUuid(listId) || !isUuid(printerId) || !isUuid(idempotencyKey)) return notAllowed;
  if (
    !isText(selection?.tag, 100) ||
    typeof selection.includeCompleted !== "boolean" ||
    !isTodoSortOrder(selection.sort)
  )
    return notAllowed;
  const member = await fullModeMember();
  if (!member) return refused("Sign in again to print.");
  return printTodoList(member, listId, printerId, selection, idempotencyKey);
}
