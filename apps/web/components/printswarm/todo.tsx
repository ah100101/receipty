"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Choice, Unavailable } from "./common";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, reviewHref, updateReview } from "./review";
import { PrintCountdown } from "./countdown";
import { useDestination, submitSlip } from "./destination";
import { type TodoList } from "@/lib/prototype/fixtures";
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
export function Todo({ printerId, listId }: { printerId: string; listId?: string }) {
  const scope = useDestination({ printerId });
  if (!scope.allowed) return <Unavailable />;
  return (
    <Lists
      key={[scope.viewer, printerId, listId].join("/")}
      printerId={printerId}
      listId={listId}
    />
  );
}
function Lists({ printerId, listId }: { printerId: string; listId?: string }) {
  const { data, printer, viewer, scenario, base, query } = useDestination({
    printerId,
  });
  const router = useRouter();
  const [visibility, setVisibility] = useState("personal");
  const [task, setTask] = useState("");
  const [tag, setTag] = useState("");
  const [filter, setFilter] = useState("");
  const [printing, setPrinting] = useState(false);
  const [editing, setEditing] = useState("");
  const [editedText, setEditedText] = useState("");
  const [editedTag, setEditedTag] = useState("");
  const available = data.lists.filter(
    (l) =>
      l.printerId === printerId &&
      (!l.owner || (l.owner === viewer && !!l.fresh === data.freshAccounts.includes(viewer))),
  );
  const list = available.find((l) => l.id === listId);
  function changeList(patch: Partial<TodoList>) {
    updateReview((s) => ({
      ...s,
      lists: s.lists.map((l) => (l === list ? { ...l, ...patch } : l)),
    }));
  }
  if (listId && !list)
    return <Unavailable message="This list is private or you no longer belong to its printer." />;
  const document = list ? listDocument(list) : undefined;
  return (
    <Workspace>
      <PageHeader
        title={list?.name ?? "To-do lists"}
        subtitle={
          list ? (list.owner ? "Personal" : "Shared") + " · " + printer!.name : printer!.name
        }
        action={
          <ReviewLink className="text-link" href={list ? base + "/todo" : base}>
            Back
          </ReviewLink>
        }
      />
      <div className="content">
        {list && document ? (
          <>
            {printing ? (
              <PrintCountdown
                document={document}
                destinations={[printer!]}
                summary="1 list"
                onStop={() => setPrinting(false)}
                onPrint={() => {
                  submitSlip({
                    document,
                    destinations: [printerId],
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
                    <details className="disclosure">
                      <summary>Filter tasks{filter && " · " + filter}</summary>
                      <Choice label="Filter by tag" value={filter} onChange={setFilter}>
                        <option value="">All tags</option>
                        {Array.from(new Set(list.tasks.map((t) => t.tag).filter(Boolean))).map(
                          (t) => (
                            <option key={t}>{t}</option>
                          ),
                        )}
                      </Choice>
                    </details>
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
                              <Input
                                value={editedTag}
                                onChange={(e) => setEditedTag(e.target.value)}
                              />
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
          </>
        ) : (
          <>
            <section className="stack">
              {available.map((l) => (
                <ReviewLink className="list-row" key={l.id} href={base + "/todo/" + l.id}>
                  <span>{l.name}</span>
                  <span className="text-meta">
                    {l.owner ? "Personal" : "Shared"} · {l.tasks.length} tasks
                  </span>
                </ReviewLink>
              ))}
            </section>
            <details className="disclosure">
              <summary>New list</summary>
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
                  router.push(reviewHref(base + "/todo/" + id, query));
                }}
              >
                <label className="field">
                  List name
                  <Input name="name" required placeholder="Saturday errands…" />
                </label>
                <Choice label="Who can edit" value={visibility} onChange={setVisibility}>
                  <option value="personal">Just me</option>
                  <option value="shared">Everyone at this printer</option>
                </Choice>
                <Button type="submit" variant="outline">
                  Create list
                </Button>
              </form>
            </details>
          </>
        )}
      </div>
    </Workspace>
  );
}
