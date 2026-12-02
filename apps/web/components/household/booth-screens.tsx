import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { readAiAllowance } from "@/lib/agent/usage";
import { guestKeepsakeIds, readKeepsake } from "@/lib/booth/keepsakes";
import { fullModeEnabled } from "@/lib/environment";
import { readGroup } from "@/lib/household/groups";
import { memberPrinters } from "@/lib/household/membership";
import { householdSession, requireFullModePerson } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { BoothCapture } from "./booth-capture";
import { BoothKeepsake } from "./booth-keepsake";
import { PasskeySignIn } from "./household-controls";
import { DeleteKeepsakeButton, KeepsakeGuestGate } from "./keepsake-controls";
import { Screen, timeUntil } from "./screens";

// The Photo Booth prints a strip of three photos for a group, someone in it, or the person's own
// printer, and keeps the colour photos as a keepsake the strip's code opens.

export async function GroupBoothScreen({ groupId, to }: { groupId: string; to: string | string[] | undefined }) {
  const person = await requireFullModePerson();
  const group = uuidPattern.test(groupId) ? await readGroup(person, groupId) : null;
  if (!group) notFound();
  const ownPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === person.userId));
  if (!ownPrinter) throw new Error(`${person.userId} reads group ${groupId} without a printer in it.`);
  const people = [...new Map(group.printers.flatMap((printer) => printer.members).map((member) => [member.userId, member])).values()]
    .filter((member) => member.userId !== person.userId)
    .sort((first, second) => first.name.localeCompare(second.name));
  const initialPersonId = people.find((member) => member.userId === to)?.userId ?? null;
  const returnPath = initialPersonId ? `/groups/${groupId}/people/${initialPersonId}` : `/groups/${groupId}`;
  return (
    <Screen title="Photo Booth">
      <BoothCapture
        returnPath={returnPath}
        captionsAvailable={!(await readAiAllowance(ownPrinter.id)).exhausted}
        place={{
          kind: "group",
          groupId,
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
      <Link className="text-link" href={returnPath}>
        Back to {initialPersonId ? people.find((member) => member.userId === initialPersonId)?.name : group.name}
      </Link>
    </Screen>
  );
}

export async function PrinterBoothScreen({ printerId }: { printerId: string }) {
  const person = await requireFullModePerson();
  const [printer] = uuidPattern.test(printerId) ? await memberPrinters(person.userId, printerId) : [];
  if (!printer) notFound();
  const returnPath = `/printers/${printerId}/console`;
  return (
    <Screen title="Photo Booth">
      <BoothCapture
        returnPath={returnPath}
        captionsAvailable={!(await readAiAllowance(printerId)).exhausted}
        place={{ kind: "printer", printerId, printerName: printer.name }}
      />
      <Link className="text-link" href={returnPath}>
        Back to {printer.name}
      </Link>
    </Screen>
  );
}

/** Where a strip's code lands: the colour photos, their clips and captions, for whoever may see them. */
export async function KeepsakeScreen({ keepsakeId }: { keepsakeId: string }) {
  // Who may open a keepsake, and for how long, depends on this moment, so it renders per request.
  await connection();
  if (!fullModeEnabled() || !uuidPattern.test(keepsakeId)) notFound();
  const session = await householdSession();
  const view = await readKeepsake(session?.user.id ?? null, keepsakeId, guestKeepsakeIds((await cookies()).getAll()));
  if (!view) notFound();
  if (view.kind === "gone")
    return (
      <Screen title="Booth keepsake">
        <p>{view.reason === "expired" ? "This keepsake expired after 30 days." : "The photos in this keepsake were deleted."}</p>
      </Screen>
    );
  if (view.kind === "closed")
    return (
      <Screen title="Booth keepsake">
        {view.guestWindowOpen && !view.forOnePerson && <KeepsakeGuestGate keepsakeId={keepsakeId} />}
        {session ? (
          <p>These photos belong to another printer.</p>
        ) : (
          <>
            <p>{view.forOnePerson ? "This strip was for one person. Sign in to open it." : "Sign in to open this keepsake."}</p>
            <PasskeySignIn staysOnPage />
          </>
        )}
      </Screen>
    );
  return (
    <Screen title="Booth keepsake">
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
      />
      {view.readerOwnsIt && <DeleteKeepsakeButton keepsakeId={keepsakeId} />}
    </Screen>
  );
}
