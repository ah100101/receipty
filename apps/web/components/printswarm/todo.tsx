"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Choice, Unavailable } from "./common";
import { Disclosure } from "./disclosure";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, reviewHref, updateReview, useReview } from "./review";
import { PrintCountdown } from "./countdown";
import { submitSlip } from "./destination";
import { type Printer, type TodoList } from "@/lib/prototype/fixtures";
import { type PrintDocument } from "@/lib/prototype/print-document";
export function listDocument(list: TodoList): PrintDocument {
  return {
    title: list.name,
    audience: list.owner ? "Personal list" : "Shared printer list",
    printerId: list.printerId,
    theme: "list",
    elements: [
      ...list.tasks.map((t) => ({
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
  const available = data.lists.filter(
    (list) =>
      printers.some((printer) => printer.id === list.printerId) &&
      (!list.owner ||
        (list.owner === viewer && !!list.fresh === data.freshAccounts.includes(viewer))),
  );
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
      key={viewer + list.id}
      list={list}
      printer={printers.find((p) => p.id === list.printerId)!}
    />
  );
}
function ListEditor({ list, printer }: { list: TodoList; printer: Printer }) {
  const { viewer, scenario } = useReview();
  const [task, setTask] = useState("");
  const [tag, setTag] = useState("");
  const [filter, setFilter] = useState("");
  const [printing, setPrinting] = useState(false);
  const [editing, setEditing] = useState("");
  const [editedText, setEditedText] = useState("");
  const [editedTag, setEditedTag] = useState("");
  function changeList(patch: Partial<TodoList>) {
    updateReview((s) => ({
      ...s,
      lists: s.lists.map((l) => (l === list ? { ...l, ...patch } : l)),
    }));
  }
  const document = listDocument(list);
  return (
    <Workspace>
      <PageHeader title={list.name} back={{ href: "/todo", label: "Back to To-do" }} />
      <div className="content">
        <p className="text-meta">
          {list.owner ? "Personal" : "Shared"} · {printer.name}
        </p>
        {printing ? (
          <PrintCountdown
            document={document}
            destinations={[printer]}
            summary="1 list"
            onStop={() => setPrinting(false)}
            onPrint={() => {
              submitSlip({
                document,
                destinations: [printer.id],
                viewer,
                scenario,
              });
              setPrinting(false);
            }}
          />
        ) : (
          <>
            <section className="stack">
              <div className="row between">
                <h2>Tasks</h2>
                <Button onClick={() => setPrinting(true)}>Print list</Button>
              </div>
              {list.tasks.some((task) => task.tag) && (
                <Disclosure title={<>Filter tasks{filter && " · " + filter}</>}>
                  <Choice label="Filter by tag" value={filter} onChange={setFilter}>
                    <option value="">All tags</option>
                    {Array.from(new Set(list.tasks.map((t) => t.tag).filter(Boolean))).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </Choice>
                </Disclosure>
              )}
              {list.tasks
                .filter((t) => !filter || t.tag === filter)
                .map((t) => (
                  <div className="list-row" key={t.id}>
                    {editing === t.id ? (
                      <form
                        className="stack"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!editedText.trim()) return;
                          changeList({
                            tasks: list.tasks.map((old) =>
                              old.id === t.id
                                ? {
                                    ...old,
                                    text: editedText.trim(),
                                    tag: editedTag.trim(),
                                  }
                                : old,
                            ),
                          });
                          setEditing("");
                        }}
                      >
                        <label>
                          Task text
                          <Input
                            value={editedText}
                            required
                            onChange={(e) => setEditedText(e.target.value)}
                          />
                        </label>
                        <label>
                          Task tag
                          <Input value={editedTag} onChange={(e) => setEditedTag(e.target.value)} />
                        </label>
                        <div className="actions">
                          <Button type="submit">Save task</Button>
                          <Button variant="outline" onClick={() => setEditing("")}>
                            Cancel
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() =>
                              changeList({
                                tasks: list.tasks.filter((old) => old.id !== t.id),
                              })
                            }
                          >
                            Delete task
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <label className="row">
                          <Checkbox
                            aria-label={t.text}
                            checked={t.done}
                            onCheckedChange={(done) =>
                              changeList({
                                tasks: list.tasks.map((old) =>
                                  old.id === t.id ? { ...old, done } : old,
                                ),
                              })
                            }
                          />
                          <span>
                            {t.text}
                            {t.tag && <small className="text-meta block">{t.tag}</small>}
                          </span>
                        </label>
                        <Button
                          variant="ghost"
                          aria-label={"Edit " + t.text}
                          onClick={() => {
                            setEditing(t.id);
                            setEditedText(t.text);
                            setEditedTag(t.tag);
                          }}
                        >
                          Edit
                        </Button>
                      </>
                    )}
                  </div>
                ))}
            </section>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (!task.trim()) return;
                changeList({
                  tasks: [
                    ...list.tasks,
                    {
                      id: crypto.randomUUID(),
                      text: task.trim(),
                      done: false,
                      tag: tag.trim(),
                    },
                  ],
                });
                setTask("");
                setTag("");
              }}
            >
              <label className="field">
                Task name
                <Input
                  name="task"
                  required
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                />
              </label>
              <label className="field">
                Tag (optional)
                <Input name="tag" value={tag} onChange={(e) => setTag(e.target.value)} />
              </label>

              <Button type="submit">Add task</Button>
            </form>
          </>
        )}
      </div>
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
      <PageHeader title="To-do" />
      <div className="content">
        {printers.map((printer) => {
          const printerLists = lists.filter((list) => list.printerId === printer.id);
          if (!printerLists.length) return null;
          return (
            <section key={printer.id}>
              {printers.length > 1 && <h2>{printer.name}</h2>}
              {printerLists.map((list) => (
                <ReviewLink
                  className="list-row"
                  key={list.id}
                  href={"/printers/" + printer.id + "/todo/" + list.id}
                >
                  <span>{list.name}</span>
                  <span className="text-meta">
                    {list.owner ? "Personal" : "Shared"} · {list.tasks.length}{" "}
                    {list.tasks.length === 1 ? "task" : "tasks"}
                  </span>
                </ReviewLink>
              ))}
            </section>
          );
        })}
        <Disclosure title="New list">
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("name")).trim();
              if (!name) return;
              const id = crypto.randomUUID();
              updateReview((s) => ({
                ...s,
                lists: [
                  ...s.lists,
                  {
                    id,
                    name,
                    printerId,
                    owner: visibility === "personal" ? viewer : undefined,
                    fresh: s.freshAccounts.includes(viewer),
                    tasks: [],
                  },
                ],
              }));
              router.push(reviewHref("/printers/" + printerId + "/todo/" + id, query));
            }}
          >
            <label className="field">
              List name
              <Input name="name" required placeholder="Saturday errands…" />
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
              <option value="shared">Everyone at this printer</option>
            </Choice>
            <Button type="submit" variant="outline">
              Create list
            </Button>
          </form>
        </Disclosure>
      </div>
    </Workspace>
  );
}
