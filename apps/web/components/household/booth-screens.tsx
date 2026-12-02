import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { readAiAllowance } from "@/lib/agent/usage";
import { guestKeepsakeIds, readKeepsake } from "@/lib/booth/keepsakes";
import { fullModeEnabled } from "@/lib/environment";
import { householdSession } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { BoothCapture } from "./booth-capture";
import { BoothKeepsake } from "./booth-keepsake";
import type { groupCapturePlace, printerCapturePlace } from "./camera-screens";
import { PasskeySignIn } from "./household-controls";
import { DeleteKeepsakeButton, KeepsakeGuestGate } from "./keepsake-controls";
import { timeUntil } from "./screens";

// The Photo Booth prints a strip of three photos for a group, someone in it, or the person's own
// printer, and keeps the colour photos as a keepsake the strip's code opens.

export async function GroupBoothContent({ place }: { place: ReturnType<typeof groupCapturePlace> }) {
  const { person, group, people, initialPersonId, back } = await place;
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

export async function PrinterBoothContent({ place }: { place: ReturnType<typeof printerCapturePlace> }) {
  const { printer, back } = await place;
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
  // Who may open a keepsake, and for how long, depends on this moment, so it renders per request.
  await connection();
  if (!fullModeEnabled() || !uuidPattern.test(keepsakeId)) notFound();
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
          view.guestUntil
            ? `The printed code opens these photos for ${timeUntil(view.guestUntil)} more. Each photo is kept for 30 days.`
            : "Each photo is kept for 30 days."
        }
        deleteControl={view.readerOwnsIt && <DeleteKeepsakeButton keepsakeId={keepsakeId} />}
      />
    </div>
  );
}
