"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, Images, ListTodo, Printer as PrinterIcon, Settings2 } from "lucide-react";
import { Message, MessageContent } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { ApprovalCard } from "./approval";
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
  const { allowed, printer, base, owned } = useDestination({ printerId });
  if (!allowed || !printer)
    return <Unavailable home={owned[0] && "/printers/" + owned[0].id + "/console"} />;
  return (
    <PageHeader
      title={<PrinterName printer={printer} />}
      icon={<PrinterTile size={40} printer={printer} />}
      subtitle="Your private conversation with Eve"
      action={
        <ReviewLink className="button" aria-label="Printer settings" href={base + "/settings"}>
          <Settings2 size={18} />
        </ReviewLink>
      }
    />
  );
}
export function EveRail({ printerId }: { printerId: string }) {
  const { allowed, printer, base, data } = useDestination({ printerId });
  if (!allowed || !printer) return null;
  return (
    <>
      <h2>At your printer</h2>
      <div className="row">
        <PrinterTile size={40} printer={printer} />
        <div>
          <PrinterName printer={printer} />
          <p className="text-meta">{printer.quiet ? "Napping until 6:00 PM" : "Ready to print"}</p>
        </div>
      </div>
      <p>{printer.voice}</p>
      <ReviewLink className="button" href={base + "/console"}>
        Printer console
      </ReviewLink>
      <div className="rail-rule" />
      <h2>Print approvals</h2>
      {Object.values(data.approvals)
        .filter((a) => a.printerId === printerId)
        .map((a) => (
          <ReviewLink key={a.id} className="text-link" href={base + "/approvals/" + a.id}>
            {a.document.title} · {a.outcome ?? "Pending"}
          </ReviewLink>
        ))}
    </>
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
    if (scenario === "budget") {
      append({
        role: "assistant",
        text: "My caption and recipe budget is used up. You can still print your words, photos and lists.",
      });
      return;
    }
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
        append({ role: "assistant", text: "Choose a person or group connected to this printer." });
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
      updateReview((s) => ({ ...s, approvals: { ...s.approvals, [approval.id]: approval } }));
      append({
        role: "assistant",
        text: "The slip is ready for approval.",
        approvalId: approval.id,
      });
      return;
    }
    const document = /recipe|tomato|toast/i.test(text)
      ? { ...recipe, printerId, audience: "From " + printer!.name + "’s kitchen" }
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
        <h2>Conversation</h2>
        {!turns.length && (
          <div className="stack">
            <div className="row">
              <PrinterTile printer={printer!} />
              <PrinterName printer={printer!} />
            </div>
            <p>
              {scenario === "budget"
                ? "My Eve budget is used up. Ordinary printing is available."
                : "What would you like to put on paper?"}
            </p>
            <div className="actions">
              <Button variant="outline" onClick={() => ask("Print a tomato toast recipe")}>
                Print a recipe
              </Button>
              <Button variant="outline" onClick={() => ask("Send a slip to the group")}>
                Send a group slip
              </Button>
            </div>
          </div>
        )}
        {!turns.length &&
          viewer === "alex" &&
          printerId === "pip" &&
          scenario === "normal" &&
          !data.freshAccounts.includes(viewer) && (
            <section className="last-print">
              <h2>Last print</h2>
              <div className="feed-item">
                <Slip document={recipe} />
                <div className="stack compact">
                  <p>Sunday’s recipe</p>
                  <p className="text-meta">Yesterday · At your printer</p>
                  <DeliveryLine printer={printer!} delivery={{ printerId, state: "printed" }} />
                </div>
              </div>
            </section>
          )}
        <div role="log" aria-label="Private conversation" className="stack">
          {turns.map((t, i) => (
            <Message align={t.role === "user" ? "end" : "start"} key={i}>
              <MessageContent className="message stack compact">
                <strong>{t.role === "user" ? name : <PrinterName printer={printer!} />}</strong>
                {t.role === "user" ? (
                  <Bubble align="end" variant="muted">
                    <BubbleContent>{t.text}</BubbleContent>
                  </Bubble>
                ) : (
                  <p>{t.text}</p>
                )}
                {t.document && (
                  <Trace>
                    <TraceCollapsible defaultOpen>
                      <TraceCollapsibleTrigger>
                        <TraceLine>
                          <TraceTitle>Print result</TraceTitle>
                        </TraceLine>
                      </TraceCollapsibleTrigger>
                      <TraceCollapsibleContent>
                        <Slip document={t.document} />
                        {t.jobId &&
                          data.feed
                            .find((e) => e.id === t.jobId)
                            ?.deliveries.map((d) => (
                              <DeliveryLine key={d.printerId} delivery={d} printer={printer!} />
                            ))}
                      </TraceCollapsibleContent>
                    </TraceCollapsible>
                  </Trace>
                )}
                {t.approvalId && (
                  <>
                    <ApprovalCard approval={data.approvals[t.approvalId]} />
                    <ReviewLink className="text-link" href={base + "/approvals/" + t.approvalId}>
                      Open shared approval
                    </ReviewLink>
                  </>
                )}
              </MessageContent>
            </Message>
          ))}
        </div>
        {ownMedia.map((e) => (
          <Slip key={e.id} document={e.document} />
        ))}
        <div ref={tail} />
        <details className="compact-details">
          <summary>Printer tools and approvals</summary>
          <EveRail printerId={printerId} />
        </details>
      </div>
      <div className="composer-dock">
        {pending ? (
          <PrintCountdown
            document={pending}
            destinations={[printer!]}
            summary={"1 slip at " + printer!.name}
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
              ask(prompt);
            }}
          >
            <InputGroup>
              <InputGroupTextarea
                aria-label="Message Eve"
                name="prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask for a recipe or a slip…"
              />
              <InputGroupAddon align="block-end" className="composer-tools">
                <ReviewLink className="tool" href={base + "/booth"}>
                  <Images />
                  Photo Booth
                </ReviewLink>
                <ReviewLink className="tool" href={base + "/camera"}>
                  <Camera />
                  Camera
                </ReviewLink>
                <ReviewLink className="tool" href={base + "/todo"}>
                  <ListTodo />
                  To-do
                </ReviewLink>
                {scenario === "budget" && (
                  <Button
                    variant="outline"
                    type="button"
                    disabled={!prompt.trim()}
                    onClick={() => {
                      setPending(
                        messageDocument(
                          "From " + name,
                          "To " + printer!.name,
                          printerId,
                          prompt.trim(),
                        ),
                      );
                      setPrompt("");
                    }}
                  >
                    <PrinterIcon />
                    Print my words
                  </Button>
                )}
                <Button type="submit" disabled={!prompt.trim()}>
                  Send
                </Button>
              </InputGroupAddon>
            </InputGroup>
          </form>
        )}
      </div>
    </>
  );
}
