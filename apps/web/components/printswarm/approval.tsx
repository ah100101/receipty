"use client";
import { Item, ItemActions, ItemContent } from "@/components/ui/item";
import { Button } from "@/components/ui/button";
import { people, PROTOTYPE_NOW, type PersonId } from "@/lib/prototype/fixtures";
import { clockTime, type Approval } from "@/lib/prototype/data";
import { PrinterName, PrinterTile } from "./identity";
import { Slip } from "./slip";
import { PageHeader, Workspace } from "./shell-parts";
import { Unavailable } from "./common";
import { updateReview, useReview } from "./review";
import { submitSlip } from "./destination";
export function ApprovalCard({
  approval,
  showPaper = true,
}: {
  approval: Approval;
  showPaper?: boolean;
}) {
  const { data, viewer, scenario, owned, mode } = useReview();
  if (mode === "service" || scenario === "guest" || !owned.some((p) => p.id === approval.printerId))
    return <Unavailable />;
  const group = data.groups.find((g) => g.id === approval.groupId);
  const targets = data.printers.filter((p) => approval.destinations.includes(p.id));
  const sender = data.printers.find((p) => p.id === approval.printerId);
  const lostAccess =
    scenario === "lost-access" ||
    !sender?.members.includes(approval.owner) ||
    !group?.printerIds.includes(approval.printerId) ||
    targets.some(
      (p) =>
        !group.printerIds.includes(p.id) ||
        (approval.personId && !p.members.includes(approval.personId)),
    );
  const expired = scenario === "approval-expired" || approval.deadline <= PROTOTYPE_NOW;
  const outcome =
    approval.outcome ??
    (scenario === "approved-elsewhere"
      ? "Approved by Morgan"
      : expired
        ? "Approval deadline passed"
        : lostAccess
          ? "Requester lost access"
          : undefined);
  function decide(approved: boolean) {
    if (outcome) return;
    let accepted = false;
    updateReview((s) => {
      const current = s.approvals[approval.id];
      if (!current || current.outcome) return s;
      accepted = true;
      return {
        ...s,
        approvals: {
          ...s.approvals,
          [approval.id]: {
            ...current,
            outcome: approved ? "Approved by " + people[viewer] : "Not sent",
          },
        },
      };
    });
    if (accepted && approved)
      submitSlip({
        id: "send-" + approval.id,
        document: approval.document,
        destinations: approval.destinations,
        groupId: approval.groupId,
        personId: approval.personId,
        viewer: approval.owner,
        scenario,
      });
  }
  return (
    <Item variant="outline" className="approval">
      <ItemContent className="stack">
        {outcome && <h2>{outcome}</h2>}
        {showPaper && (
          <Slip document={approval.document} draft={!outcome?.startsWith("Approved")} />
        )}
        <div className="stack compact">
          {targets.map((p) => (
            <div className="row" key={p.id}>
              <PrinterTile printer={p} size={20} />
              <PrinterName printer={p} />
            </div>
          ))}
        </div>
        <p className="text-meta">Approve by {clockTime(approval.deadline)}</p>
        {!outcome && (
          <ItemActions className="actions">
            <Button onClick={() => decide(true)}>Print to {targets.length} printers</Button>
            <Button variant="outline" onClick={() => decide(false)}>
              Don’t send
            </Button>
          </ItemActions>
        )}
      </ItemContent>
    </Item>
  );
}
export function ApprovalPage({ printerId, approvalId }: { printerId: string; approvalId: string }) {
  const { data, owned, scenario, mode } = useReview();
  const approval = data.approvals[approvalId];
  if (
    !approval ||
    approval.printerId !== printerId ||
    !owned.some((p) => p.id === printerId) ||
    scenario === "guest" ||
    mode === "service"
  )
    return <Unavailable />;
  return (
    <Workspace>
      <PageHeader
        title="Print approval"
        back={{
          href: "/printers/" + printerId,
          parent: owned.find((p) => p.id === printerId)!.name,
        }}
      />
      <div className="content">
        <ApprovalCard approval={approval} />
      </div>
    </Workspace>
  );
}
