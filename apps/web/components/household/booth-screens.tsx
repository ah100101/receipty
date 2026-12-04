import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { readAiAllowance } from "@/lib/agent/usage";
import { guestKeepsakeIds, readKeepsake } from "@/lib/booth/keepsakes";
import { fullModeEnabled } from "@/lib/environment";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { BoothCapture } from "./booth-capture";
import { BoothKeepsake } from "./booth-keepsake";
import { groupCapturePlace, printerCapturePlace } from "./camera-screens";
import { PasskeySignIn } from "./household-controls";
import { ClockTime } from "./clock-time";
import { DeleteKeepsakeButton, KeepsakeGuestGate } from "./keepsake-controls";

// The Photo Booth prints a strip of three photos for a group, someone in it, or the person's own
// printer, and keeps the colour photos as a keepsake the strip's code opens.

export async function GroupBoothContent({
  address,
  search,
}: {
  address: Promise<{ groupId: string }>;
  search: Promise<{ to?: string | string[] }>;
}) {
  const { person, group, people, initialPersonId, back } = await groupCapturePlace(address, search);
  const ownPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === person.userId));
  if (!ownPrinter) throw new Error(`${person.userId} reads group ${group.id} without a printer in it.`);
  return (
    <div className="content stack">
      <BoothCapture
        returnPath={back.href}
        captionsAvailable={!(await readAiAllowance(ownPrinter.id)).exhausted}
        place={{
          kind: "group",
          groupId: group.id,
          groupName: group.name,
          printers: group.printers.map((printer) => ({
            id: printer.id,
            name: printer.name,
            memberUserIds: printer.members.map((member) => member.userId),
          })),
          people,
          initialPersonId,
        }}
      />
    </div>
  );
}

export async function PrinterBoothContent({ address }: { address: Promise<{ printerId: string }> }) {
  const { printer, back } = await printerCapturePlace(address);
  return (
    <div className="content stack">
      <BoothCapture
        returnPath={back.href}
        captionsAvailable={!(await readAiAllowance(printer.id)).exhausted}
        place={{ kind: "printer", printerId: printer.id, printerName: printer.name }}
      />
    </div>
  );
}

/** Where a strip's code lands: the colour photos, their clips and captions, for whoever may see them. */
export async function KeepsakeContent({ address }: { address: Promise<{ keepsakeId: string }> }) {
  const { keepsakeId } = await address;
  if (!fullModeEnabled() || !isUuid(keepsakeId)) notFound();
  const session = await householdSession();
  const view = await readKeepsake(session?.user.id ?? null, keepsakeId, guestKeepsakeIds((await cookies()).getAll()));
  if (!view) notFound();
  if (view.kind === "gone")
    return (
      <div className="content stack">
        <p>{view.reason === "expired" ? "This keepsake expired after 30 days." : "The photos in this keepsake were deleted."}</p>
      </div>
    );
  if (view.kind === "closed") {
    const refusal = session ? (
      <p>These photos belong to another printer.</p>
    ) : (
      <>
        <p>{view.forOnePerson ? "This strip was for one person. Sign in to open it." : "Sign in to open this keepsake."}</p>
        <PasskeySignIn staysOnPage />
      </>
    );
    return (
      <div className="content stack">
        {view.guestWindowOpen && !view.forOnePerson ? <KeepsakeGuestGate keepsakeId={keepsakeId} otherwise={refusal} /> : refusal}
      </div>
    );
  }
  return (
    <div className="content stack">
      <BoothKeepsake
        moments={view.moments.map((moment, index) => ({
          photoSrc: `/media/${moment.photoMediaId}`,
          clipSrc: moment.clipMediaId && `/media/${moment.clipMediaId}`,
          description: `Booth photo ${index + 1}`,
          caption: moment.caption,
        }))}
        notice={view.notice}
        access={
          // A time, not a countdown, stays true while the page stays open.
          view.guestUntil ? (
            <>
              The printed code opens these photos until <ClockTime instant={view.guestUntil} form="deadline" />. Each
              photo is kept for 30 days.
            </>
          ) : (
            "Each photo is kept for 30 days."
          )
        }
        deleteControl={view.readerOwnsIt && <DeleteKeepsakeButton keepsakeId={keepsakeId} />}
      />
    </div>
  );
}
