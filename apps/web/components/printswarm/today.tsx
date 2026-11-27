"use client";

import { useState } from "react";
import { Check, Printer as PrintIcon, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { PROTOTYPE_NOW, type Printer, type TodoList } from "@/lib/prototype/fixtures";
import { accessibleLists } from "@/lib/prototype/data";
import type { PrintDocument } from "@/lib/prototype/print-document";
import { Choice, Unavailable } from "./common";
import { PrintCountdown } from "./countdown";
import { submitSlip } from "./destination";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, useReview, updateReview } from "./review";

const day = new Date(PROTOTYPE_NOW);
const dayStamp = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(day);
const dayLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  weekday: "long",
  month: "long",
  day: "numeric",
}).format(day);
function taskKey(list: TodoList, taskId: string) {
  return [list.printerId, list.id, taskId].join("/");
}

export function Today() {
  const { data, viewer, owned, scenario, mode } = useReview();
  if (!owned.length || scenario === "guest" || mode === "service") return <Unavailable />;
  const account = (data.freshAccounts.includes(viewer) ? "new/" : "") + viewer;
  return (
    <DailyPlan
      key={[account, ...owned.map((printer) => printer.id)].join("/")}
      account={account}
      lists={accessibleLists(data, viewer, owned)}
      printers={owned}
    />
  );
}
function DailyPlan({
  lists,
  printers,
  account,
}: {
  lists: TodoList[];
  printers: Printer[];
  account: string;
}) {
  const { data, viewer, scenario, query } = useReview();
  const key = account + "/" + dayStamp;
  const selection = data.dailyPlans[key] ?? [];
  const [draft, setDraft] = useState<string[]>([]);
  const [printerId, setPrinterId] = useState(printers[0].id);
  const [paper, setPaper] = useState<PrintDocument>();
  const [undo, setUndo] = useState<{ list: TodoList; taskId: string }>();
  if (query.has("plan") && query.get("plan") !== key)
    return <Unavailable message="This daily list belongs to a different account or day." />;
  const printer = printers.find((item) => item.id === printerId) ?? printers[0];
  const groups = lists
    .map((list) => ({ list, tasks: list.tasks.filter((task) => !task.done) }))
    .filter((group) => group.tasks.length);
  const plan = groups
    .map(({ list, tasks }) => ({
      list,
      tasks: tasks.filter((task) => selection.includes(taskKey(list, task.id))),
    }))
    .filter((group) => group.tasks.length);
  const taskCount = plan.reduce((total, group) => total + group.tasks.length, 0);
  function mark(list: TodoList, taskId: string, done: boolean) {
    updateReview((state) => ({
      ...state,
      lists: state.lists.map((current) =>
        current.id === list.id && current.printerId === list.printerId
          ? {
              ...current,
              tasks: current.tasks.map((task) => (task.id === taskId ? { ...task, done } : task)),
            }
          : current,
      ),
    }));
    setUndo(done ? { list, taskId } : undefined);
  }
  function preparePrint() {
    setPaper({
      title: "Today",
      audience: dayLabel,
      theme: "list",
      printerId: printer.id,
      elements: [
        ...plan.flatMap(({ list, tasks }) => [
          { type: "heading" as const, text: listName(list) },
          ...tasks.map((task) => ({
            type: "text" as const,
            text: "[ ] " + task.text + (task.tag ? " · " + task.tag : ""),
          })),
        ]),
        {
          type: "qr",
          label: "Open my day",
          href: "/todo/today?plan=" + encodeURIComponent(key),
        },
      ],
    });
  }
  function listName(list: TodoList) {
    return (
      list.name +
      (printers.length > 1 ? " · " + printers.find((item) => item.id === list.printerId)!.name : "")
    );
  }
  return (
    <Workspace>
      <PageHeader title="Today" back={{ href: "/todo", parent: "To-do" }} />
      <div className="content todo-content daily-plan">
        {paper ? (
          <PrintCountdown
            document={paper}
            destinations={[printer]}
            summary={taskCount + (taskCount === 1 ? " task" : " tasks")}
            onStop={() => setPaper(undefined)}
            onPrint={() => {
              submitSlip({
                document: paper,
                destinations: [printer.id],
                privateOwner: viewer,
                viewer,
                scenario,
              });
              toast.success("Daily list sent to " + printer.name);
              setPaper(undefined);
            }}
          />
        ) : (
          <>
            <p className="list-scope">
              <Sun aria-hidden="true" />
              {dayLabel}
            </p>
            {!taskCount && (
              <p className="day-empty">
                {selection.length &&
                lists.some((list) =>
                  list.tasks.some(
                    (task) => task.done && selection.includes(taskKey(list, task.id)),
                  ),
                )
                  ? "All checked off for today."
                  : groups.length
                    ? "Pick what you want to get done today."
                    : "Your lists have no open tasks."}
              </p>
            )}
            {plan.map(({ list, tasks }) => (
              <section key={taskKey(list, "")}>
                <h2>
                  <ReviewLink
                    className="text-link"
                    href={"/printers/" + list.printerId + "/todo/" + list.id}
                  >
                    {listName(list)}
                  </ReviewLink>
                </h2>
                <ul className="task-list">
                  {tasks.map((task) => (
                    <li key={task.id}>
                      <label className="daily-task">
                        <input
                          type="checkbox"
                          checked={false}
                          aria-label={task.text}
                          onChange={() => mark(list, task.id, true)}
                        />
                        <span className="daily-check" aria-hidden="true" />
                        <span>{task.text}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {undo && (
              <div className="undo-row">
                <span role="status">Task completed</span>
                <button onClick={() => mark(undo.list, undo.taskId, false)}>Undo</button>
              </div>
            )}
            <div className="day-actions">
              {!!groups.length && (
                <Dialog
                  onOpenChange={(open) => {
                    if (open) setDraft(selection);
                  }}
                >
                  <DialogTrigger render={<Button variant={taskCount ? "outline" : "default"} />}>
                    {taskCount ? "Edit today’s list" : "Choose tasks"}
                  </DialogTrigger>
                  <DialogContent className="form-dialog daily-picker">
                    <DialogTitle>Choose tasks for today</DialogTitle>
                    <div className="daily-picker-groups">
                      {groups.map(({ list, tasks }) => (
                        <fieldset key={taskKey(list, "")}>
                          <legend>{listName(list)}</legend>
                          {tasks.map((task) => {
                            const id = taskKey(list, task.id);
                            const checked = draft.includes(id);
                            return (
                              <label className="daily-task" key={id}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setDraft((previous) =>
                                      checked
                                        ? previous.filter((key) => key !== id)
                                        : [...previous, id],
                                    )
                                  }
                                />
                                <span className="daily-check" aria-hidden="true">
                                  {checked && <Check />}
                                </span>
                                <span>{task.text}</span>
                              </label>
                            );
                          })}
                        </fieldset>
                      ))}
                    </div>
                    <DialogClose
                      render={
                        <Button
                          onClick={() => {
                            updateReview((state) => ({
                              ...state,
                              dailyPlans: { ...state.dailyPlans, [key]: draft },
                            }));
                            setUndo(undefined);
                          }}
                        />
                      }
                    >
                      Done
                    </DialogClose>
                  </DialogContent>
                </Dialog>
              )}
              {!!taskCount && (
                <Button onClick={preparePrint}>
                  <PrintIcon aria-hidden="true" />
                  Print my day
                </Button>
              )}
            </div>
            {!!taskCount && printers.length > 1 && (
              <Choice label="Print to" value={printer.id} onChange={setPrinterId}>
                {printers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Choice>
            )}
          </>
        )}
      </div>
    </Workspace>
  );
}
