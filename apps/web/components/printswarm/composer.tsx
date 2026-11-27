"use client";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import {
  Camera,
  Images,
  Plus,
  ListTodo,
  MessageSquare,
  Printer as PrinterIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { readImage } from "./image-file";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Choice } from "./common";
import { PrintCountdown } from "./countdown";
import { Slip } from "./slip";
import { PrinterTile, PrinterName } from "./identity";
import { ReviewLink } from "./review";
import { type Destination, submitSlip, useDestination } from "./destination";
import { messageDocument, type PrintDocument } from "@/lib/prototype/print-document";
import { clockTime } from "@/lib/prototype/data";
import { hour, people, PROTOTYPE_NOW, type PersonId } from "@/lib/prototype/fixtures";

const drafts = new Map<string, PrintDocument>();
const subscribers = new Set<() => void>();
function publish(key: string, doc?: PrintDocument) {
  if (doc) drafts.set(key, doc);
  else drafts.delete(key);
  subscribers.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}
export function ComposeRail(props: Destination) {
  const { viewer, name, home, allowed, owned, group } = useDestination(props);
  const key = viewer + home;
  const doc = useSyncExternalStore(
    subscribe,
    () => drafts.get(key),
    () => undefined,
  );
  if (!allowed) return null;
  return (
    <>
      <h2>Slip preview</h2>
      <Slip
        document={
          doc ??
          messageDocument(
            "From " + name,
            "To " + (props.personId ? people[props.personId as PersonId] : group?.name),
            owned[0].id,
            "Your message will appear here.",
          )
        }
      />
      <p className="text-meta">58 mm paper · Actual print preview</p>
      <div className="rail-rule" />
      <h2>On this route</h2>
      {group?.printerIds.map((id) => (
        <RailPrinter key={id} id={id} {...props} />
      ))}
    </>
  );
}
function RailPrinter({ id, ...props }: Destination & { id: string }) {
  const { targets, scenario } = useDestination(props);
  const p = targets.find((p) => p.id === id)!;
  const held = p.quiet || (scenario === "quiet" && id === "fig");
  const offline = scenario === "offline" && id === "lantern";
  return (
    <div className="row">
      <PrinterTile printer={p} held={held || offline} />
      <span>
        <PrinterName printer={p} />
        <small className="text-meta block">
          {held ? "Napping until 6:00 PM" : offline ? "Offline since 2:14 PM" : "Online"}
        </small>
      </span>
    </div>
  );
}
export function Composer(props: Destination) {
  const scope = useDestination(props);
  if (!scope.allowed || !scope.group) return null;
  return <ComposeForm key={scope.viewer + scope.home} {...props} />;
}
function ComposeForm(props: Destination) {
  const { viewer, name, scenario, owned, group, targets, home, base } = useDestination(props);
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [ids, setIds] = useState<string[] | null>(null);
  const [person, setPerson] = useState<PersonId | undefined>(props.personId as PersonId);
  const [replyHours, setReplyHours] = useState(0);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const sender = owned.find((p) => group!.printerIds.includes(p.id))!;
  const selected = targets.filter((p) =>
    person ? p.members.includes(person) : ids === null || ids.includes(p.id),
  );
  const label = person
    ? people[person]
    : ids === null
      ? group!.name
      : selected.map((p) => p.name).join(", ");
  function documentFor(text: string, code?: string) {
    const doc = messageDocument(
      person ? "For " + people[person] + " · From " + name : "From " + name,
      "To " + label,
      sender.id,
      text,
    );
    if (photo) {
      if (!body.trim()) doc.elements = [];
      doc.elements.unshift({ type: "photo", src: photo, description: "Attached photo" });
    }
    if (replyHours) {
      doc.elements.push({
        type: "deadline",
        text: "Replies until " + clockTime(PROTOTYPE_NOW + replyHours * hour),
      });
      if (code) doc.elements.push({ type: "qr", href: "/reply/" + code, label: "Scan to reply" });
    }
    return doc;
  }
  const key = viewer + home;
  const draft = documentFor(body || "Your message will appear here.", pending);
  const syncPreview = useEffectEvent(() => publish(key, draft));
  useEffect(() => {
    syncPreview();
    return () => publish(key);
  }, [key, body, photo, person, ids, replyHours, pending, label, name]);
  const copy = "Print " + selected.length + (selected.length === 1 ? " slip" : " slips");
  const mediaQuery = new URLSearchParams();
  if (props.personId) mediaQuery.set("fromPerson", props.personId);
  if (person) mediaQuery.set("to", person);
  else if (ids) mediaQuery.set("printers", ids.join(","));
  const suffix = mediaQuery.size ? "?" + mediaQuery : "";
  function edit(text: string) {
    setBody(text);
    setError("");
  }
  const options = Array.from(new Set(targets.flatMap((p) => p.members)));
  const audience = (
    <div className="recipient-row">
      <span className="text-meta">To</span>
      <Button
        className="chip"
        variant="outline"
        aria-pressed={!person && ids === null}
        onClick={() => {
          setIds(null);
          setPerson(undefined);
        }}
      >
        Everyone
      </Button>
      {targets.map((p) => (
        <Button
          key={p.id}
          className="chip"
          variant="outline"
          aria-pressed={!person && !!ids?.includes(p.id)}
          onClick={() => {
            setPerson(undefined);
            setIds((old) =>
              old?.includes(p.id) ? old.filter((id) => id !== p.id) : [...(old ?? []), p.id],
            );
          }}
        >
          <PrinterTile printer={p} size={20} />
          <PrinterName printer={p} />
        </Button>
      ))}
      <Combobox
        items={options}
        value={person ?? null}
        itemToStringLabel={(id) => people[id]}
        onValueChange={(value) => setPerson(value ?? undefined)}
      >
        <ComboboxInput aria-label="Address someone" placeholder="Person…" />
        <ComboboxContent>
          <ComboboxList>
            {(id: PersonId) => (
              <ComboboxItem key={id} value={id}>
                {people[id]}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
  return (
    <div className="composer-dock">
      {pending ? (
        <PrintCountdown
          document={draft}
          destinations={selected}
          summary={copy + " · " + label}
          onStop={() => setPending("")}
          onPrint={() => {
            submitSlip({
              id: pending,
              document: draft,
              destinations: selected.map((p) => p.id),
              viewer,
              scenario,
              groupId: group!.id,
              personId: person,
              deadline: replyHours ? PROTOTYPE_NOW + replyHours * hour : undefined,
            });
            setPending("");
            setPhoto("");
            edit("");
            publish(key);
          }}
        >
          {audience}
        </PrintCountdown>
      ) : (
        <div className="composer">
          {audience}
          <input
            ref={fileInput}
            className="sr-only"
            tabIndex={-1}
            type="file"
            accept="image/*"
            aria-label="Photo attachment"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file)
                try {
                  setPhoto(await readImage(file));
                  setError("");
                } catch (reason) {
                  setError(String(reason));
                }
            }}
          />
          {photo && (
            <div className="attachment row">
              <img src={photo} width="44" height="44" alt="Attached photo" />
              <Button variant="ghost" onClick={() => setPhoto("")}>
                Remove photo
              </Button>
            </div>
          )}
          <Textarea
            name="message"
            aria-label="Slip text"
            value={body}
            onChange={(e) => edit(e.target.value)}
            placeholder="Write something for the paper…"
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {replyHours > 0 && (
            <Choice
              label="Reply window"
              value={String(replyHours)}
              onChange={(v) => setReplyHours(Number(v))}
            >
              {[1, 4, 12, 24].map((n) => (
                <option key={n} value={n}>
                  {n} hours
                </option>
              ))}
            </Choice>
          )}
          <div className="composer-tools">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="outline" size="icon" aria-label="More print actions" />}
              >
                <Plus />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={() => fileInput.current?.click()}>
                  Attach photo
                </DropdownMenuItem>
                <DropdownMenuItem render={<ReviewLink href={base + "/booth" + suffix} />}>
                  Photo Booth
                </DropdownMenuItem>
                <DropdownMenuItem render={<ReviewLink href={base + "/camera" + suffix} />}>
                  Camera
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ReviewLink href={base + "/booth" + suffix} className="tool">
              <Images />
              Photo Booth
            </ReviewLink>
            <ReviewLink href={base + "/camera" + suffix} className="tool">
              <Camera />
              Camera
            </ReviewLink>
            <ReviewLink href={"/printers/" + sender.id + "/todo"} className="tool">
              <ListTodo />
              To-do
            </ReviewLink>
            <Button
              variant="ghost"
              className="tool"
              aria-pressed={!!replyHours}
              onClick={() => setReplyHours(replyHours ? 0 : 4)}
            >
              <MessageSquare />
              Ask for replies
            </Button>
            <Button
              onClick={() => {
                if ((!body.trim() && !photo) || !selected.length) {
                  setError(
                    !body.trim() && !photo ? "Write a message to print." : "Choose a destination.",
                  );
                  return;
                }
                setPending("send-" + crypto.randomUUID());
              }}
            >
              <PrinterIcon />
              {copy}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
