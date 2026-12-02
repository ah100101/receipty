import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PrinterTile } from "./identity";
import { memberPrinters } from "@/lib/household/membership";
import { requireFullModePerson } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { listTodoLists, readTodoList, type TodoListSummary } from "@/lib/household/todos";
import { TitledContent } from "./page-frame";
import { NewTodoListDialog, TodoListEditor } from "./todo-controls";

// To-dos belong to full mode. Personal lists stay with the person. Shared lists stay with a printer.


/** A list with a ring for how much of it is done, its first open tasks, and its printer when there is a choice. */
function ListLink({ list, showsPrinter }: { list: TodoListSummary; showsPrinter: boolean }) {
  const preview = list.openTasks.slice(0, 2).join(" · ");
  const doneCount = list.taskCount - list.openTasks.length;
  return (
    <Link className="todo-list-link" href={`/todo/${list.id}`}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
        className="list-progress"
        data-color={list.printer?.color}
      >
        <circle cx="14" cy="14" r="10" stroke="var(--rule)" strokeWidth="3" />
        {list.taskCount > 0 && (
          <circle
            cx="14"
            cy="14"
            r="10"
            stroke="currentColor"
            strokeWidth="3"
            pathLength="100"
            strokeDasharray={`${(100 * doneCount) / list.taskCount} 100`}
            transform="rotate(-90 14 14)"
          />
        )}
      </svg>
      <span className="list-preview">
        <strong>{list.name}</strong>
        <small>{preview || (list.taskCount ? "All checked off" : "Empty list")}</small>
        {showsPrinter && list.printer && (
          <small className="list-printer">
            <PrinterTile printer={list.printer} size={20} />
            <span className="font-printer">{list.printer.name}</span>
          </small>
        )}
      </span>
      <span className="open-count">
        {list.openTasks.length}
        <span className="sr-only"> open tasks</span>
      </span>
      <ChevronRight aria-hidden="true" />
    </Link>
  );
}

export async function TodoIndexContent() {
  const person = await requireFullModePerson();
  const [lists, printers] = await Promise.all([listTodoLists(person), memberPrinters(person.userId)]);
  const sections = [
    { title: "Personal", lists: lists.filter((list) => !list.printer) },
    { title: "Shared", lists: lists.filter((list) => list.printer) },
  ];
  return (
    <div className="content todo-content list-index">
      {sections.map(
        (section) =>
          section.lists.length > 0 && (
            <section key={section.title}>
              <h2>{section.title}</h2>
              {section.lists.map((list) => (
                <ListLink key={list.id} list={list} showsPrinter={printers.length > 1} />
              ))}
            </section>
          ),
      )}
      {!lists.length && <p className="text-meta">Create a list for yourself or for your printer.</p>}
      <NewTodoListDialog printers={printers.map(({ id, name }) => ({ id, name }))} />
    </div>
  );
}

export async function TodoListScreen({ address }: { address: Promise<{ listId: string }> }) {
  const { listId } = await address;
  const person = await requireFullModePerson();
  const list = uuidPattern.test(listId) ? await readTodoList(person, listId) : null;
  if (!list)
    return (
      <TitledContent title="To-do">
        <p>This list is private or you no longer belong to its printer.</p>
        <Link className="text-link" href="/todo">
          Your lists
        </Link>
      </TitledContent>
    );
  return <TodoListEditor key={list.id} list={list} />;
}
