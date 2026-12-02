import { notFound } from "next/navigation";
import { cache } from "react";
import { readGroup } from "@/lib/household/groups";
import { memberPrinters } from "@/lib/household/membership";
import { requireFullModePerson } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { listOwnPhotos } from "@/lib/media/media";
import { CameraCapture } from "./camera-capture";
import type { BackLinkTarget } from "./page-frame";

// The Camera takes one photo at a time for a group, someone in it, or the person's own printer.

/**
 * The group a Camera or Photo Booth page sends to, and the person in it when `to` names one. The way
 * back leads to that person's slips, or else to the group. A page's header and content share this read.
 */
export const groupCapturePlace = cache(
  async (address: Promise<{ groupId: string }>, search: Promise<{ to?: string | string[] }>) => {
    const [{ groupId }, { to }] = await Promise.all([address, search]);
    const person = await requireFullModePerson();
    const group = uuidPattern.test(groupId) ? await readGroup(person, groupId) : null;
    if (!group) notFound();
    const people = [...new Map(group.printers.flatMap((printer) => printer.members).map((member) => [member.userId, member])).values()]
      .filter((member) => member.userId !== person.userId)
      .sort((first, second) => first.name.localeCompare(second.name));
    const initialPerson = people.find((member) => member.userId === to) ?? null;
    const back: BackLinkTarget = initialPerson
      ? { href: `/groups/${groupId}/people/${initialPerson.userId}`, parent: initialPerson.name }
      : { href: `/groups/${groupId}`, parent: group.name };
    return { person, group, people, initialPersonId: initialPerson?.userId ?? null, back };
  },
);

/** The person's own printer that a Camera or Photo Booth page prints on. The way back leads to its chat. */
export const printerCapturePlace = cache(async (address: Promise<{ printerId: string }>) => {
  const { printerId } = await address;
  const person = await requireFullModePerson();
  const [printer] = uuidPattern.test(printerId) ? await memberPrinters(person.userId, printerId) : [];
  if (!printer) notFound();
  const back: BackLinkTarget = { href: `/printers/${printerId}`, parent: printer.name };
  return { person, printer, back };
});

/** The person's photos from the last 30 days, which only they see here. */
async function OwnPhotos({ userId }: { userId: string }) {
  const photos = await listOwnPhotos({ userId });
  if (!photos.length) return null;
  return (
    <section className="stack">
      <h2>Your photos</h2>
      <p className="text-meta">Only you see these. Each is kept for 30 days.</p>
      <div className="own-photos">
        {photos.map((photo) => (
          <a key={photo.mediaId} href={`/media/${photo.mediaId}`}>
            <img src={`/media/${photo.mediaId}`} alt={`Photo from ${photo.createdAt.toDateString()}`} width={96} height={72} />
          </a>
        ))}
      </div>
    </section>
  );
}

export async function GroupCameraContent({ place }: { place: ReturnType<typeof groupCapturePlace> }) {
  const { person, group, people, initialPersonId, back } = await place;
  return (
    <div className="content">
      <CameraCapture
        returnPath={back.href}
        destination={{
          kind: "group",
          groupId: group.id,
          groupName: group.name,
          printers: group.printers.map((printer) => ({ id: printer.id, memberUserIds: printer.members.map((member) => member.userId) })),
          people,
          initialPersonId,
        }}
        ownPhotos={<OwnPhotos userId={person.userId} />}
      />
    </div>
  );
}

export async function PrinterCameraContent({ place }: { place: ReturnType<typeof printerCapturePlace> }) {
  const { person, printer, back } = await place;
  return (
    <div className="content">
      <CameraCapture
        returnPath={back.href}
        destination={{ kind: "printer", printerId: printer.id, printerName: printer.name }}
        ownPhotos={<OwnPhotos userId={person.userId} />}
      />
    </div>
  );
}
