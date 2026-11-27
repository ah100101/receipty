"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, History, Printer as PrinterIcon, Settings, Stamp } from "lucide-react";
import { Message, MessageContent } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Disclosure } from "./disclosure";
import { ComposerMenu } from "./composer-menu";
import { DeliveryLine } from "./delivery";
import { PrintCountdown } from "./countdown";
import { Unavailable } from "./common";
import { PageHeader } from "./shell-parts";
import { people, recipe, PROTOTYPE_NOW, hour, type PersonId } from "@/lib/prototype/fixtures";
import { hasGroupAccess, type Approval, type ChatTurn } from "@/lib/prototype/data";
import { messageDocument, type PrintDocument } from "@/lib/prototype/print-document";
import { PrinterTile, PrinterName } from "./identity";
import { ReviewLink, updateReview } from "./review";
import { submitSlip, useDestination } from "./destination";
import { Slip } from "./slip";
export function EveHeader({ printerId }: { printerId: string }) {
  const { allowed, printer, base, owned, data, viewer, scenario } = useDestination({ printerId });
  const fresh = data.freshAccounts.includes(viewer);
  const turns = data.chats[(fresh ? "new/" : "") + viewer + "/" + printerId] ?? [];
  const linkedApprovals = new Set(turns.map((turn) => turn.approvalId));
  const previousRecipe =
    !fresh && !turns.length && viewer === "alex" && printerId === "pip" && scenario === "normal";
  if (!allowed || !printer)
    return <Unavailable home={owned[0] && "/printers/" + owned[0].id + "/console"} />;
  return (
    <PageHeader
      title={<PrinterName printer={printer} />}
      icon={<PrinterTile size={40} printer={printer} />}
      menu={
        <>
          <h2>{printer.name}</h2>
          <ReviewLink className="nav-item" href={base + "/settings"}>
            <Settings aria-hidden="true" />
            Printer settings
          </ReviewLink>
          <ReviewLink className="nav-item" href={base + "/console"}>
            <PrinterIcon aria-hidden="true" />
            Printer console
          </ReviewLink>
          {previousRecipe && (
            <Disclosure
              title={
                <>
                  <History aria-hidden="true" />
                  Last print
                </>
              }
            >
              <Slip document={recipe} />
            </Disclosure>
          )}
          {Object.values(data.approvals)
            .filter(
              (approval) => approval.printerId === printerId && !linkedApprovals.has(approval.id),
            )
            .map((approval) => (
              <ReviewLink
                className="nav-item"
                key={approval.id}
                href={base + "/approvals/" + approval.id}
              >
                <Stamp aria-hidden="true" />
                {approval.document.title} · {approval.outcome ?? "Pending approval"}
              </ReviewLink>
            ))}
        </>
      }
    />
  );
}
export function EveChat({ printerId }: { printerId: string }) {
  const { allowed, viewer, scenario } = useDestination({ printerId });
  if (!allowed) return null;
  return <Thread key={[viewer, printerId, scenario].join("/")} printerId={printerId} />;
}
function Thread({ printerId }: { printerId: string }) {
  const { data, viewer, scenario, name, owned, printer, base } = useDestination({ printerId });
  const key = (data.freshAccounts.includes(viewer) ? "new/" : "") + viewer + "/" + printerId;
  const turns = data.chats[key] ?? [];
  const [prompt, setPrompt] = useState("");
  const [pending, setPending] = useState<PrintDocument>();
  const tail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (turns.length) tail.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length]);
  function append(...added: ChatTurn[]) {
    updateReview((s) => ({
      ...s,
      chats: { ...s.chats, [key]: [...(s.chats[key] ?? []), ...added] },
    }));
  }
  function ask(value: string) {
    const text = value.trim();
    if (!text) return;
    setPrompt("");
    append({ role: "user", text });
    const addressed = Object.keys(people).find(
      (id) => id !== viewer && new RegExp("\\b" + people[id as PersonId] + "\\b", "i").test(text),
    ) as PersonId | undefined;
    const available = data.groups.filter(
      (g) => g.printerIds.includes(printerId) && hasGroupAccess(g, owned),
    );
    const group =
      available.find((g) => text.toLowerCase().includes(g.name.toLowerCase())) ??
      available.find(
        (g) =>
          !addressed ||
          data.printers.some((p) => g.printerIds.includes(p.id) && p.members.includes(addressed)),
      );
    if (addressed || /group|everyone|friends|book club/i.test(text)) {
      const destinations = group?.printerIds.filter(
        (id) => !addressed || data.printers.find((p) => p.id === id)?.members.includes(addressed),
      );
      if (!group || !destinations?.length) {
        append({
          role: "assistant",
          text: "Choose a person or group connected to this printer.",
        });
        return;
      }
      const document = messageDocument(
        addressed ? "For " + people[addressed] + " · From " + name : "From " + name,
        "To " + (addressed ? people[addressed] : group.name),
        printerId,
        text.includes(":")
          ? text.slice(text.indexOf(":") + 1).trim()
          : "Meet at the market on Saturday?",
      );
      const approval: Approval = {
        id: crypto.randomUUID(),
        printerId,
        owner: viewer,
        groupId: group.id,
        personId: addressed,
        destinations,
        document,
        deadline: PROTOTYPE_NOW + hour,
      };
      updateReview((s) => ({
        ...s,
        approvals: { ...s.approvals, [approval.id]: approval },
      }));
      append({
        role: "assistant",
        text: "The slip is ready for approval.",
        approvalId: approval.id,
      });
      return;
    }
    const document = /recipe|tomato|toast/i.test(text)
      ? {
          ...recipe,
          printerId,
          audience: "From " + printer!.name + "’s kitchen",
        }
      : messageDocument("From " + name, "To " + printer!.name, printerId, text);
    append({ role: "assistant", text: "Here’s the slip for your printer." });
    setPending(document);
  }
  const ownMedia = data.feed.filter(
    (e) =>
      e.privateAccount === (data.freshAccounts.includes(viewer) ? "new/" : "") + viewer &&
      e.document.printerId === printerId &&
      e.document.elements.some((el) => el.type === "photo"),
  );
  return (
    <>
      <div className="content chat-history">
        {!turns.length && !ownMedia.length && (
          <div className="chat-empty">
            <p>
              {scenario === "budget"
                ? "Eve’s budget is used up. You can still print your words."
                : "What would you like to print?"}
            </p>
          </div>
        )}
        <div role="log" aria-label="Private conversation" className="stack">
          {turns.map((t, i) => (
            <Message align={t.role === "user" ? "end" : "start"} key={i}>
              <MessageContent className="message stack compact">
                <span className="sr-only">{t.role === "user" ? name : printer!.name}</span>
                {t.role === "user" ? (
                  <Bubble align="end" variant="muted">
                    <BubbleContent>{t.text}</BubbleContent>
                  </Bubble>
                ) : (
                  <p>{t.text}</p>
                )}
                {t.document && (
                  <Disclosure title="Print result" open>
                    <Slip document={t.document} />
                    {t.jobId &&
                      data.feed
                        .find((e) => e.id === t.jobId)
                        ?.deliveries.map((d) => (
                          <DeliveryLine key={d.printerId} delivery={d} printer={printer!} />
                        ))}
                  </Disclosure>
                )}
                {t.approvalId && (
                  <ReviewLink className="text-link" href={base + "/approvals/" + t.approvalId}>
                    Open shared approval
                  </ReviewLink>
                )}
              </MessageContent>
            </Message>
          ))}
        </div>
        {ownMedia.map((e) => (
          <Slip key={e.id} document={e.document} />
        ))}
        <div ref={tail} />
      </div>
      <div className="composer-dock">
        {pending ? (
          <PrintCountdown
            document={pending}
            destinations={[printer!]}
            summary="1 slip"
            onPrint={() => {
              const jobId = submitSlip({
                document: pending,
                destinations: [printerId],
                viewer,
                scenario,
                privateOwner: viewer,
              });
              append({
                role: "assistant",
                text: "Sent to the print queue.",
                document: pending,
                jobId,
              });
              setPending(undefined);
            }}
            onStop={() => {
              append({
                role: "assistant",
                text: "Print stopped. Your draft is here.",
                document: pending,
              });
              setPending(undefined);
            }}
          />
        ) : (
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (scenario === "budget") {
                setPending(
                  messageDocument("From " + name, "To " + printer!.name, printerId, prompt.trim()),
                );
                setPrompt("");
              } else ask(prompt);
            }}
          >
            <ComposerMenu base={base} />
            <Textarea
              rows={1}
              aria-label={"Message " + printer!.name}
              name="prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder={
                scenario === "budget" ? "Write a slip…" : "Message " + printer!.name + "…"
              }
            />
            <Button
              size="icon"
              type="submit"
              aria-label={scenario === "budget" ? "Print my words" : "Send"}
              disabled={!prompt.trim()}
            >
              {scenario === "budget" ? <PrinterIcon /> : <ArrowUp />}
            </Button>
          </form>
        )}
      </div>
    </>
  );
}
