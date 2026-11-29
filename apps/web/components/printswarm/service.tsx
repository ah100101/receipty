"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Choice, Unavailable } from "./common";
import { PrinterPageHeader, Workspace } from "./shell-parts";
import { reviewHref, updateReview, useReview } from "./review";
import { PrinterName } from "./identity";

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
