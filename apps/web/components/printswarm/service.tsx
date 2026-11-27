"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Cable, Copy as CopyIcon, KeyRound, Settings2, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Choice, Confirm, Unavailable } from "./common";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, updateReview, useReview, people } from "./review";
import { Avatar, PrinterName, PrinterTile } from "./identity";
import { DeliveryLine } from "./delivery";
import { printState } from "@/lib/prototype/data";
import { type DeliveryState, type Printer } from "@/lib/prototype/fixtures";

export function QuietHours({ printer }: { printer: Printer }) {
  const { scenario } = useReview();
  return (
    <label className="list-row">
      <span>
        Quiet hours
        <small className="text-meta block">
          {printer.quiet ? "Napping until 6:00 PM" : "Accept incoming paper"}
        </small>
      </span>
      <Switch
        aria-label="Quiet hours"
        checked={printer.quiet}
        onCheckedChange={(quiet) =>
          updateReview((data) => ({
            ...data,
            printers: data.printers.map((p) => (p.id === printer.id ? { ...p, quiet } : p)),
            feed: data.feed.map((job) =>
              !job.id.startsWith("send-")
                ? job
                : {
                    ...job,
                    deliveries: job.deliveries.map((delivery) =>
                      delivery.printerId === printer.id &&
                      (delivery.state === "held" || delivery.state === "queued")
                        ? { ...delivery, state: printState({ ...printer, quiet }, scenario) }
                        : delivery,
                    ),
                  },
            ),
          }))
        }
      />
    </label>
  );
}
const jobSamples: [string, DeliveryState][] = [
  ["Morning weather", "queued"],
  ["Saturday market", "held"],
  ["Kitchen list", "offline"],
  ["Sunday tomato toast", "printed"],
  ["Afternoon forecast", "failed"],
  ["Shopping list", "expired"],
];
export function PrinterConsole({ printerId }: { printerId: string }) {
  const { data, owned, scenario } = useReview();
  const printer = owned.find((p) => p.id === printerId);
  if (!printer || scenario === "guest") return <Unavailable />;
  const state = printState(printer, scenario);
  const status =
    state === "offline"
      ? "Offline since 2:14 PM"
      : state === "held"
        ? "Napping, prints at 6:00 PM"
        : scenario === "stale"
          ? "Last check-in was yesterday"
          : "Online · Last check-in at 12:05 PM";
  return (
    <Workspace
      rail={
        <>
          <h2>Printer details</h2>
          <div className="row">
            <PrinterTile printer={printer} size={40} />
            <PrinterName printer={printer} />
          </div>
          <QuietHours printer={printer} />
          <h2>People at this printer</h2>
          {printer.members.map((id) => (
            <div className="row" key={id}>
              <Avatar name={people[id]} color={printer.color} />
              {data.profiles[id]?.name ?? people[id]}
            </div>
          ))}
          <ReviewLink className="button" href={"/printers/" + printerId + "/settings"}>
            Printer settings
          </ReviewLink>
        </>
      }
    >
      <PageHeader
        title="Printer console"
        icon={<PrinterTile size={40} printer={printer} held={state !== "queued"} />}
        subtitle={
          <>
            <PrinterName printer={printer} /> · {status}
          </>
        }
        action={
          <ReviewLink
            className="button"
            aria-label="Printer settings"
            href={"/printers/" + printerId + "/settings"}
          >
            <Settings2 size={18} />
          </ReviewLink>
        }
      />
      <div className="content">
        <section className="card stack">
          <div className="row">
            <Cable />
            <h2>Connected agents</h2>
          </div>
          <p>
            {data.connections
              .filter((c) => c.printerId === printerId && (scenario !== "empty" || !c.fixture))
              .map((c) => c.name)
              .join(" · ") || "No agents connected"}
          </p>
          <ReviewLink className="text-link" href={"/printers/" + printerId + "/connect"}>
            Manage connections
          </ReviewLink>
        </section>
        <div className="compact-details">
          <QuietHours printer={printer} />
          <p>People · {printer.members.map((id) => people[id]).join(", ")}</p>
        </div>
        <section>
          <h2>Recent jobs</h2>
          {data.feed
            .filter(
              (j) =>
                j.id.startsWith("send-") && j.deliveries.some((d) => d.printerId === printerId),
            )
            .map((j) => (
              <div className="list-row" key={j.id}>
                {j.document.title}
                <DeliveryLine
                  delivery={j.deliveries.find((d) => d.printerId === printerId)!}
                  printer={printer}
                />
              </div>
            ))}
          {scenario === "empty" ? (
            <p className="text-meta">Your first print will appear here.</p>
          ) : (
            jobSamples.map(([name, state]) => (
              <div key={name} className="list-row job">
                <span>{name}</span>
                <DeliveryLine printer={printer} delivery={{ printerId, state }} />
              </div>
            ))
          )}
        </section>
      </div>
    </Workspace>
  );
}
function CopyButton({ value }: { value: string }) {
  return (
    <Button
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success("Copied to clipboard");
        } catch {
          toast.error("Select the text and copy it manually.");
        }
      }}
    >
      <CopyIcon />
      Copy
    </Button>
  );
}
export function AgentConnections({ printerId }: { printerId: string }) {
  const { data, owned, scenario } = useReview();
  const [tokenName, setTokenName] = useState("");
  const [token, setToken] = useState("");
  const printer = owned.find((p) => p.id === printerId);
  if (!printer || scenario === "guest") return <Unavailable />;
  const command = 'claude mcp add --transport http printswarm "[YOUR PRINTSWARM URL]/mcp"';
  const connections = data.connections.filter(
    (c) => c.printerId === printerId && (scenario !== "empty" || !c.fixture),
  );
  return (
    <Workspace
      rail={
        <>
          <h2>Connection scope</h2>
          <div className="row">
            <PrinterTile printer={printer} />
            <PrinterName printer={printer} />
          </div>
          <p>Preview a slip, print it and check its status at this printer.</p>
          <ReviewLink className="text-link" href={"/printers/" + printerId + "/console"}>
            Open printer console
          </ReviewLink>
        </>
      }
    >
      <PageHeader
        title="Connect my agent"
        subtitle={
          <>
            Give an agent access to <PrinterName printer={printer} />.
          </>
        }
        icon={<Cable />}
      />
      <div className="content">
        <section className="stack card">
          <div className="row">
            <Terminal size={20} />
            <h2>Connect with MCP</h2>
          </div>
          <p>Add Printswarm to Claude Code, then choose the printer it can use.</p>
          <code>{command}</code>
          <div className="actions">
            <CopyButton value={command} />
            <ReviewLink className="button primary" href={"/connect/consent?printer=" + printerId}>
              Review consent
            </ReviewLink>
          </div>
        </section>
        <section className="stack">
          <h2>Connections</h2>
          {connections.length ? (
            connections.map((c) => (
              <div key={c.id} className="list-row">
                <span>
                  {c.name}
                  <small className="text-meta block">{c.kind}</small>
                </span>
                <Confirm
                  trigger={"Revoke " + c.name}
                  title={"Revoke " + c.name + "?"}
                  description={"This connection loses access to " + printer.name + "."}
                  confirm="Revoke connection"
                  onConfirm={() => {
                    updateReview((s) => ({
                      ...s,
                      connections: s.connections.filter(
                        (a) => a.id !== c.id || a.printerId !== printerId,
                      ),
                    }));
                    toast.success("Connection revoked");
                  }}
                />
              </div>
            ))
          ) : (
            <p>No agents connected.</p>
          )}
        </section>
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!tokenName.trim()) return;
            const id = crypto.randomUUID();
            updateReview((s) => ({
              ...s,
              connections: [
                ...s.connections,
                { id, name: tokenName.trim(), kind: "Token", printerId },
              ],
            }));
            setToken("prototype_" + id);
            setTokenName("");
          }}
        >
          <div className="row">
            <KeyRound size={20} />
            <h2>Script token</h2>
          </div>
          <label className="field">
            Token name
            <Input
              required
              name="tokenName"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="Morning weather…"
            />
          </label>
          <div>
            <Button variant="outline" type="submit">
              Create token
            </Button>
          </div>
          {token && (
            <div className="stack">
              <code>{token}</code>
              <CopyButton value={token} />
            </div>
          )}
        </form>
      </div>
    </Workspace>
  );
}
export function Consent() {
  const { owned, query, scenario } = useReview();
  const [selected, setSelected] = useState(query.get("printer") ?? "");
  const [decision, setDecision] = useState("");
  const printer = owned.find((p) => p.id === selected) ?? owned[0];
  if (!printer || scenario === "guest")
    return <Unavailable message="Sign in with a printer membership to connect Claude Code." />;
  return (
    <Workspace
      rail={
        <>
          <h2>Requested actions</h2>
          <p>
            Preview documents
            <br />
            Submit print jobs
            <br />
            Read job status
          </p>
        </>
      }
    >
      <PageHeader title="Connect Claude Code" subtitle="Review printer access" />
      <div className="content">
        <div className="card stack">
          {decision ? (
            <>
              <h2>{decision}</h2>
              <ReviewLink className="text-link" href={"/printers/" + printer.id + "/connect"}>
                Back to connections
              </ReviewLink>
            </>
          ) : (
            <>
              <h2>Allow Claude Code to print?</h2>
              <Choice label="Printer" value={printer.id} onChange={setSelected}>
                {owned.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Choice>
              <p>
                Claude Code can preview slips, print and read job status at{" "}
                <PrinterName printer={printer} />.
              </p>
              <div className="actions">
                <Button
                  onClick={() => {
                    updateReview((s) => ({
                      ...s,
                      connections: [
                        ...s.connections.filter(
                          (c) => c.id !== "claude" || c.printerId !== printer.id,
                        ),
                        { id: "claude", kind: "MCP", name: "Claude Code", printerId: printer.id },
                      ],
                    }));
                    setDecision("Connection approved");
                  }}
                >
                  Allow access
                </Button>
                <Button variant="outline" onClick={() => setDecision("Connection denied")}>
                  Deny
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </Workspace>
  );
}
