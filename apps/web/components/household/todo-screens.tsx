import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { PrinterTile } from "@/components/printswarm/identity";
import { fullModeEnabled } from "@/lib/environment";
import { memberPrinters } from "@/lib/household/membership";
import { householdSession } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { listTodoLists, readTodoList, type TodoListSummary } from "@/lib/household/todos";
import { Screen } from "./screens";
import { NewTodoListForm, TodoListEditor } from "./todo-controls";

// To-dos belong to full mode. Personal lists stay with the person. Shared lists stay with a printer.

async function signedInPerson() {
  if (!fullModeEnabled()) notFound();
  const session = await householdSession();
  if (!session) redirect("/");
  return { userId: session.user.id };
}

function ListLink({ list }: { list: TodoListSummary }) {
  const preview = list.openTasks.slice(0, 2).join(" · ");
  return (
    <Link className="todo-list-link" href={`/todo/${list.id}`}>
      <span className="list-preview">
        <strong>{list.name}</strong>
        <small>{preview || (list.taskCount ? "All checked off" : "Empty list")}</small>
        {list.printer && (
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

export async function TodoIndexScreen() {
  const person = await signedInPerson();
  const [lists, printers] = await Promise.all([listTodoLists(person), memberPrinters(person.userId)]);
  const sections = [
    { title: "Personal", lists: lists.filter((list) => !list.printer) },
    { title: "Shared", lists: lists.filter((list) => list.printer) },
  ];
  return (
    <Screen title="To-do">
      {sections.map(
        (section) =>
          section.lists.length > 0 && (
            <section key={section.title} className="stack todo-content list-index">
              <h2>{section.title}</h2>
              {section.lists.map((list) => (
                <ListLink key={list.id} list={list} />
              ))}
            </section>
          ),
      )}
      {!lists.length && <p className="text-meta">Create a list for yourself or for your printer.</p>}
      <NewTodoListForm printers={printers.map(({ id, name }) => ({ id, name }))} />
      <Link className="text-link" href="/account">
        Account
      </Link>
    </Screen>
  );
}

export async function TodoListScreen({ listId }: { listId: string }) {
  const person = await signedInPerson();
  const list = uuidPattern.test(listId) ? await readTodoList(person, listId) : null;
  if (!list)
    return (
      <Screen title="To-do">
        <p>This list is private or you no longer belong to its printer.</p>
        <Link className="text-link" href="/todo">
          Your lists
        </Link>
      </Screen>
    );
  return <TodoListEditor key={list.id} list={list} />;
}
