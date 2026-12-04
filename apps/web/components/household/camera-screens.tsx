import { cache } from "react";
import { notFound } from "next/navigation";
import { readGroup } from "@/lib/household/groups";
import { cachedMemberPrinter } from "@/lib/household/membership";
import { requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { listOwnPhotos, type OwnPhoto } from "@/lib/media/media";
import { CameraCapture } from "./camera-capture";
import type { BackLinkTarget } from "./page-frame";
import { ClockTime } from "./clock-time";

// The Camera takes one photo at a time for a group, someone in it, or the person's own printer.

/**
 * The group a Camera or Photo Booth page sends to, and the person in it when `to` names one. The way
 * back leads to that person's slips, or else to the group. Cached per request so header and content share one read.
 */
export const groupCapturePlace = cache(
  async (address: Promise<{ groupId: string }>, search: Promise<{ to?: string | string[] }>) => {
    const [{ groupId }, { to }] = await Promise.all([address, search]);
    const person = await requireFullModePerson();
    const group = isUuid(groupId) ? await readGroup(person, groupId) : null;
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

/**
 * The person's own printer that a Camera or Photo Booth page prints on. The way back leads to its chat.
 * Cached per request so header and content share one read.
 */
export const printerCapturePlace = cache(async (address: Promise<{ printerId: string }>) => {
  const { printerId } = await address;
  const person = await requireFullModePerson();
  const printer = isUuid(printerId) ? await cachedMemberPrinter(person.userId, printerId) : undefined;
  if (!printer) notFound();
  const back: BackLinkTarget = { href: `/printers/${printerId}`, parent: printer.name };
  return { person, printer, back };
});

/** The signed-in person's photos. They need only the session, so they are read beside the place. */
const signedInPersonPhotos = async () => listOwnPhotos(await requireFullModePerson());

/** The person's photos from the last 30 days, which only they see here. */
function OwnPhotos({ photos }: { photos: OwnPhoto[] }) {
  if (!photos.length) return null;
  return (
    <section className="stack">
      <h2>Your photos</h2>
      <p className="text-meta">Only you see these. Each is kept for 30 days.</p>
      <div className="own-photos">
        {photos.map((photo) => (
          <a key={photo.mediaId} href={`/media/${photo.mediaId}`}>
            {/* The link is named in the viewer's own time, which ClockTime writes. */}
            <img src={`/media/${photo.mediaId}`} alt="" width={72} height={96} loading="lazy" />
            <span className="sr-only">
              Photo from <ClockTime instant={photo.createdAt} form="feed" />
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

export async function GroupCameraContent({
  address,
  search,
}: {
  address: Promise<{ groupId: string }>;
  search: Promise<{ to?: string | string[] }>;
}) {
  const [{ group, people, initialPersonId, back }, photos] = await Promise.all([
    groupCapturePlace(address, search),
    signedInPersonPhotos(),
  ]);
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
        ownPhotos={<OwnPhotos photos={photos} />}
      />
    </div>
  );
}

export async function PrinterCameraContent({ address }: { address: Promise<{ printerId: string }> }) {
  const [{ printer, back }, photos] = await Promise.all([printerCapturePlace(address), signedInPersonPhotos()]);
  return (
    <div className="content">
      <CameraCapture
        returnPath={back.href}
        destination={{ kind: "printer", printerId: printer.id, printerName: printer.name }}
        ownPhotos={<OwnPhotos photos={photos} />}
      />
    </div>
  );
}
