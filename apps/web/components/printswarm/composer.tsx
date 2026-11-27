"use client";
import { useRef, useState } from "react";
import { Check, Printer as PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readImage } from "./image-file";
import { ComposerMenu } from "./composer-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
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
import { type Destination, submitSlip, useDestination } from "./destination";
import { messageDocument } from "@/lib/prototype/print-document";
import { clockTime, printState, deliveryCopy } from "@/lib/prototype/data";
import { hour, people, PROTOTYPE_NOW, type PersonId } from "@/lib/prototype/fixtures";

export function Composer(props: Destination) {
  const scope = useDestination(props);
  if (!scope.allowed || !scope.group) return null;
  return <ComposeForm key={scope.viewer + scope.home} {...props} />;
}
function ComposeForm(props: Destination) {
  const { viewer, name, scenario, owned, group, targets, base } = useDestination(props);
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [ids, setIds] = useState<string[] | null>(null);
  const [person, setPerson] = useState<PersonId | undefined>(props.personId as PersonId);
  const [replyHours, setReplyHours] = useState(0);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<"Recipients" | "Reply window" | "Slip preview" | null>(null);
  const sender = owned.find((p) => group!.printerIds.includes(p.id))!;
  const selected = targets.filter((p) =>
    person ? p.members.includes(person) : ids === null || ids.includes(p.id),
  );
  const label = person
    ? people[person]
    : ids === null
      ? group!.name
      : selected.map((p) => p.name).join(", ");
  const defaultAudience = props.personId ? people[props.personId as PersonId] : group!.name;
  function documentFor(text: string, code?: string) {
    const doc = messageDocument(
      person ? "For " + people[person] + " · From " + name : "From " + name,
      "To " + label,
      sender.id,
      text,
    );
    if (photo) {
      if (!body.trim()) doc.elements = [];
      doc.elements.unshift({
        type: "photo",
        src: photo,
        description: "Attached photo",
      });
    }
    if (replyHours) {
      doc.elements.push({
        type: "deadline",
        text: "Replies until " + clockTime(PROTOTYPE_NOW + replyHours * hour),
      });
      if (code)
        doc.elements.push({
          type: "qr",
          href: "/reply/" + code,
          label: "Scan to reply",
        });
    }
    return doc;
  }
  const draft = documentFor(body, pending);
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
    <div className="stack compact">
      <Button
        variant="ghost"
        className="recipient-option"
        aria-pressed={!person && ids === null}
        onClick={() => {
          setIds(null);
          setPerson(undefined);
        }}
      >
        Everyone {!person && ids === null && <Check />}
      </Button>
      {targets.map((printer) => {
        const printerState = printState(printer, scenario);
        const active = !person && !!ids?.includes(printer.id);
        return (
          <Button
            key={printer.id}
            className="recipient-option"
            variant="ghost"
            aria-label={printer.name}
            aria-pressed={active}
            onClick={() => {
              setPerson(undefined);
              setIds((old) =>
                old?.includes(printer.id)
                  ? old.filter((id) => id !== printer.id)
                  : [...(old ?? []), printer.id],
              );
            }}
          >
            <PrinterTile printer={printer} size={20} held={printerState !== "queued"} />
            <PrinterName printer={printer} />
            {printerState !== "queued" && (
              <span className="text-meta">{deliveryCopy[printerState]}</span>
            )}
            {active && <Check />}
          </Button>
        );
      })}
      <Combobox
        items={options}
        value={person ?? null}
        itemToStringLabel={(id) => people[id]}
        onValueChange={(value) => setPerson(value ?? undefined)}
      >
        <ComboboxInput aria-label="Address someone" placeholder="Address a person…" />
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
          summary={person || ids === null ? copy + " · " + label : copy}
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
          }}
        >
          <Button variant="ghost" onClick={() => setPanel("Recipients")}>
            Change recipients
          </Button>
        </PrintCountdown>
      ) : (
        <div>
          {(replyHours > 0 || label !== defaultAudience) && (
            <p className="compose-context">
              {[
                label !== defaultAudience ? "To " + (label || "no printers") : "",
                replyHours ? "Replies open for " + replyHours + "h" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}

          <input
            ref={fileInput}
            className="sr-only"
            tabIndex={-1}
            type="file"
            accept="image/*"
            aria-label="Photo attachment"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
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
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              if (!selected.length) {
                setPanel("Recipients");
                return;
              }
              if (body.trim() || photo) setPending("send-" + crypto.randomUUID());
            }}
          >
            <ComposerMenu base={base} suffix={suffix} todoHref={"/printers/" + sender.id + "/todo"}>
              <DropdownMenuItem onClick={() => setPanel("Recipients")}>Recipients</DropdownMenuItem>
              <DropdownMenuItem onClick={() => fileInput.current?.click()}>
                Attach photo
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPanel("Reply window")}>
                Reply window
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!body.trim() && !photo}
                onClick={() => setPanel("Slip preview")}
              >
                Preview slip
              </DropdownMenuItem>
            </ComposerMenu>
            <Textarea
              rows={1}
              name="message"
              aria-label="Slip text"
              value={body}
              onChange={(e) => edit(e.target.value)}
              placeholder={label === defaultAudience ? "Write to " + label + "…" : "Write a slip…"}
            />
            <Button
              size="icon"
              type="submit"
              aria-label={copy}
              title={copy}
              disabled={!body.trim() && !photo}
            >
              <PrinterIcon />
            </Button>
          </form>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      <Dialog
        open={panel !== null}
        onOpenChange={(open) => {
          if (!open) setPanel(null);
        }}
      >
        <DialogContent showCloseButton={panel === "Slip preview"}>
          <DialogTitle>{panel}</DialogTitle>
          {panel === "Recipients" && audience}
          {panel === "Reply window" && (
            <Choice
              label="Accept replies for"
              value={String(replyHours)}
              onChange={(value) => setReplyHours(Number(value))}
            >
              <option value="0">Off</option>
              {[1, 4, 12, 24].map((hours) => (
                <option key={hours} value={hours}>
                  {hours} hours
                </option>
              ))}
            </Choice>
          )}
          {panel === "Slip preview" ? (
            <Slip document={draft} />
          ) : (
            <Button
              disabled={panel === "Recipients" && !selected.length}
              onClick={() => setPanel(null)}
            >
              Done
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
