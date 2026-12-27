import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { readAiAllowance } from "@/lib/agent/usage";
import { guestKeepsakeIds, readKeepsake } from "@/lib/booth/keepsakes";
import { cachedMemberPrinters } from "@/lib/cached-reads";
import { fullModeEnabled } from "@/lib/environment";
import { otherPeopleInGroup, readMemberGroups } from "@/lib/household/groups";
import { householdSession, requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { BoothCapture } from "./booth-capture";
import { BoothKeepsake } from "./booth-keepsake";
import { groupCapturePlace } from "./camera-screens";
import { ClockTime } from "./clock-time";
import { PasskeySignIn } from "./household-controls";
import { DeleteKeepsakeButton, KeepsakeGuestGate } from "./keepsake-controls";

// The Photo Booth prints a strip of three photos for a group, someone in it, or standalone to any of
// the person's printers or groups, and keeps the color photos as a keepsake the strip's code opens.

export async function GroupBoothContent({
  address,
  search,
}: {
  address: Promise<{ groupId: string }>;
  search: Promise<{ to?: string | string[]; toPrinter?: string | string[] }>;
}) {
  const { person, group, people, initialPersonId, initialPrinterIds, back } = await groupCapturePlace(address, search);
  const ownPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === person.userId));
  if (!ownPrinter) throw new Error(`${person.userId} reads group ${group.id} without a printer in it.`);
  return (
    <div className="content stack">
      <BoothCapture
        returnPath={back.href}
        place={{
          kind: "group",
          groupId: group.id,
          groupName: group.name,
          captionsAvailable: !(await readAiAllowance(ownPrinter.id)).exhausted,
          printers: group.printers.map((printer) => ({
            id: printer.id,
            name: printer.name,
            icon: printer.icon,
            color: printer.color,
            memberUserIds: printer.members.map((member) => member.userId),
          })),
          people,
          initialPersonId,
          initialPrinterIds,
        }}
      />
    </div>
  );
}

export async function StandaloneBoothContent() {
  const person = await requireFullModePerson();
  const [printers, groups] = await Promise.all([cachedMemberPrinters(person.userId), readMemberGroups(person)]);
  const allowances = new Map(
    await Promise.all(
      printers.map(async (printer) => [printer.id, !(await readAiAllowance(printer.id)).exhausted] as const),
    ),
  );
  return (
    <div className="content stack">
      <BoothCapture
        place={{
          kind: "standalone",
          printers: printers.map(({ id, name }) => ({
            id,
            name,
            captionsAvailable: allowances.get(id) ?? false,
          })),
          groups: groups.flatMap((group) => {
            const ownPrinter = group.printers.find((printer) =>
              printer.members.some((member) => member.userId === person.userId),
            );
            if (!ownPrinter) return [];
            return [
              {
                id: group.id,
                name: group.name,
                captionsAvailable: allowances.get(ownPrinter.id) ?? false,
                printers: group.printers.map((printer) => ({
                  id: printer.id,
                  name: printer.name,
                  icon: printer.icon,
                  color: printer.color,
                  memberUserIds: printer.members.map((member) => member.userId),
                })),
                people: otherPeopleInGroup(group, person.userId),
              },
            ];
          }),
        }}
      />
    </div>
  );
}

/** Where a strip's code lands: the color photos, their clips and captions, for whoever may see them. */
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
