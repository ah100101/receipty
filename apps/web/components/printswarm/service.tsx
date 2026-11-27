"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Cable, ChevronRight, Copy as CopyIcon, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Choice, Confirm, Unavailable } from "./common";
import { PrinterPageHeader, Workspace } from "./shell-parts";
import { ReviewLink, reviewHref, updateReview, useReview } from "./review";
import { PrinterName } from "./identity";
import { DeliveryStatus } from "./delivery";
import { printAvailability, deliveryStatus } from "@/lib/prototype/data";
import { type DeliveryState } from "@/lib/prototype/fixtures";

const jobSamples: [string, DeliveryState][] = [
  ["Morning weather", "queued"],
  ["Saturday market", "held"],
  ["Kitchen list", "offline"],
  ["Sunday tomato toast", "printed"],
  ["Afternoon forecast", "failed"],
  ["Shopping list", "expired"],
];
export function PrinterConsole({ printerId }: { printerId: string }) {
  const { data, owned, scenario, mode } = useReview();
  const printer = owned.find((p) => p.id === printerId);
  if (!printer || scenario === "guest") return <Unavailable />;
  const availability = printAvailability(printer, scenario);
  const { state } = availability;
  const status =
    state === "offline"
      ? "Offline since 2:14 PM"
      : state === "held"
        ? deliveryStatus(availability)
        : scenario === "stale"
          ? "Last check-in was yesterday"
          : "Online · Last check-in at 12:05 PM";
  const connections = data.connections.filter(
    (connection) =>
      connection.printerId === printerId && (scenario !== "empty" || !connection.fixture),
  );
  const jobs = data.feed.flatMap((entry) => {
    const delivery = entry.deliveries.find((item) => item.printerId === printerId);
    return entry.id.startsWith("send-") && delivery
      ? [{ id: entry.id, title: entry.document.title, delivery }]
      : [];
  });
  if (scenario !== "empty") {
    for (const [title, state] of jobSamples) {
      const delivery =
        printer.quietHours !== undefined && (state === "queued" || state === "held")
          ? { printerId, ...availability }
          : { printerId, state, resumeAt: state === "held" ? "18:00" : undefined };
      jobs.push({ id: title, title, delivery });
    }
  }
  return (
    <Workspace>
      <PrinterPageHeader
        printer={printer}
        section="console"
        held={state !== "queued"}
        serviceMode={mode === "service"}
      />
      <div className="content console-content">
        <p className="text-meta">
          <span className="console-printer">
            <PrinterName printer={printer} /> ·{" "}
          </span>
          {status}
        </p>
        <section className="console-jobs">
          <h2>Recent jobs</h2>
          {jobs.length ? (
            <ul>
              {jobs.map((job) => (
                <li className="job-row" key={job.id}>
                  <span>{job.title}</span>
                  <DeliveryStatus delivery={job.delivery} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-meta">Your first print will appear here.</p>
          )}
        </section>
        <section className="console-connections workspace-aside">
          <h2>Connected agents</h2>
          {connections.length ? (
            <ul>
              {connections.map((connection) => (
                <li key={connection.id} className="connection-row">
                  {connection.kind === "Token" ? (
                    <KeyRound aria-hidden="true" />
                  ) : (
                    <Cable aria-hidden="true" />
                  )}
                  <span>{connection.name}</span>
                  <small>{connection.kind}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-meta">No agents connected</p>
          )}
          <ReviewLink className="manage-connections" href={"/printers/" + printerId + "/connect"}>
            Manage connections <ChevronRight aria-hidden="true" />
          </ReviewLink>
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
  const { data, owned, scenario, mode } = useReview();
  const [tokenName, setTokenName] = useState("");
  const [token, setToken] = useState("");
  const printer = owned.find((p) => p.id === printerId);
  if (!printer || scenario === "guest") return <Unavailable />;
  const command = 'claude mcp add --transport http printswarm "[YOUR PRINTSWARM URL]/mcp"';
  const connections = data.connections.filter(
    (c) => c.printerId === printerId && (scenario !== "empty" || !c.fixture),
  );
  return (
    <Workspace>
      <PrinterPageHeader printer={printer} section="connections" serviceMode={mode === "service"} />
      <div className="content detail-content connection-settings">
        <section className="stack">
          <h2>Connect with MCP</h2>

          <code>{command}</code>
          <div className="actions">
            <CopyButton value={command} />
            <ReviewLink className="button" href={"/connect/consent?printer=" + printerId}>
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
                  trigger="Revoke"
                  triggerLabel={"Revoke " + c.name}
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
          className="stack"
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
          <h2>Script token</h2>
          <label className="field">
            Token name
            <Input
              required
              pattern={".*\\S.*"}
              title="Enter a name for this token."
              name="tokenName"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="Morning weather…"
            />
          </label>
          <div>
            <Button type="submit">
              <KeyRound aria-hidden="true" />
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
  const { owned, query, scenario, mode } = useReview();
  const router = useRouter();
  const [decision, setDecision] = useState("");
  const printer = owned.find((p) => p.id === query.get("printer")) ?? owned[0];
  if (!printer || scenario === "guest")
    return <Unavailable message="Sign in with a printer membership to connect Claude Code." />;
  return (
    <Workspace>
      <PrinterPageHeader printer={printer} section="consent" serviceMode={mode === "service"} />
      <div className="content">
        <div className="stack">
          {decision ? (
            <h2 role="status">{decision}</h2>
          ) : (
            <>
              <Choice
                label="Printer"
                value={printer.id}
                onChange={(printerId) =>
                  router.replace(reviewHref("/connect/consent", query, { printer: printerId }), {
                    scroll: false,
                  })
                }
              >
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
                        {
                          id: "claude",
                          kind: "MCP",
                          name: "Claude Code",
                          printerId: printer.id,
                        },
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
