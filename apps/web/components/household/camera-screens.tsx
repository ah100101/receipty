import { cache } from "react";
import { notFound } from "next/navigation";
import { cachedMemberPrinters } from "@/lib/cached-reads";
import { readGroup, readMemberGroups, otherPeopleInGroup, type GroupPrinter } from "@/lib/household/groups";
import { requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { listOwnPhotos, type OwnPhoto } from "@/lib/media/media";
import { CameraCapture } from "./camera-capture";
import { ClockTime } from "./clock-time";
import type { BackLinkTarget } from "./page-frame";

// The Camera takes one photo at a time for a group, chosen printers, someone in it, or standalone.

type CaptureSearch = Promise<{ to?: string | string[]; toPrinter?: string | string[] }>;

const capturePrinters = (printers: GroupPrinter[]) =>
  printers.map(({ id, name, icon, color, members }) => ({
    id,
    name,
    icon,
    color,
    memberUserIds: members.map((member) => member.userId),
  }));

export const groupCapturePlace = cache(async (address: Promise<{ groupId: string }>, search: CaptureSearch) => {
  const [{ groupId }, { to, toPrinter }] = await Promise.all([address, search]);
  const person = await requireFullModePerson();
  const group = isUuid(groupId) ? await readGroup(person, groupId) : null;
  if (!group) notFound();
  const people = otherPeopleInGroup(group, person.userId);

  if (to !== undefined && toPrinter !== undefined) notFound();

  let initialPersonId: string | null = null;
  let initialPrinterIds: string[] = [];
  let back: BackLinkTarget = { href: `/groups/${groupId}`, parent: group.name };

  if (to !== undefined) {
    if (typeof to !== "string") notFound();
    const initialPerson = people.find((member) => member.userId === to);
    if (!initialPerson) notFound();
    initialPersonId = initialPerson.userId;
    back = { href: `/groups/${groupId}/people/${initialPerson.userId}`, parent: initialPerson.name };
  } else if (toPrinter !== undefined) {
    const rawIds = Array.isArray(toPrinter) ? toPrinter : [toPrinter];
    if (!rawIds.length || rawIds.some((id) => !isUuid(id))) notFound();
    const uniqueIds = [...new Set(rawIds)];
    const activePrinterIds = new Set(group.printers.map((printer) => printer.id));
    if (uniqueIds.some((id) => !activePrinterIds.has(id))) notFound();
    initialPrinterIds = uniqueIds;
    const params = new URLSearchParams();
    for (const id of uniqueIds) params.append("toPrinter", id);
    back = { href: `/groups/${groupId}?${params.toString()}`, parent: group.name };
  }

  return { person, group, people, initialPersonId, initialPrinterIds, back };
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
  search: CaptureSearch;
}) {
  const [{ group, people, initialPersonId, initialPrinterIds, back }, photos] = await Promise.all([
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
          printers: capturePrinters(group.printers),
          people,
          initialPersonId,
          initialPrinterIds,
        }}
        ownPhotos={<OwnPhotos photos={photos} />}
      />
    </div>
  );
}

export async function StandaloneCameraContent() {
  const person = await requireFullModePerson();
  const [printers, groups, photos] = await Promise.all([
    cachedMemberPrinters(person.userId),
    readMemberGroups(person),
    listOwnPhotos(person),
  ]);
  return (
    <div className="content">
      <CameraCapture
        destination={{
          kind: "standalone",
          printers: printers.map(({ id, name }) => ({ id, name })),
          groups: groups.map((group) => ({
            id: group.id,
            name: group.name,
            printers: capturePrinters(group.printers),
            people: otherPeopleInGroup(group, person.userId),
          })),
        }}
        ownPhotos={<OwnPhotos photos={photos} />}
      />
    </div>
  );
}
