import { cache } from "react";
import { notFound } from "next/navigation";
import { cachedMemberPrinters } from "@/lib/cached-reads";
import { readGroup, readMemberGroups, otherPeopleInGroup } from "@/lib/household/groups";
import { requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { listOwnPhotos, type OwnPhoto } from "@/lib/media/media";
import { CameraCapture } from "./camera-capture";
import { ClockTime } from "./clock-time";
import type { BackLinkTarget } from "./page-frame";

// The Camera takes one photo at a time for a group, someone in it, or standalone to any of the person's printers or groups.

export const groupCapturePlace = cache(
  async (address: Promise<{ groupId: string }>, search: Promise<{ to?: string | string[] }>) => {
    const [{ groupId }, { to }] = await Promise.all([address, search]);
    const person = await requireFullModePerson();
    const group = isUuid(groupId) ? await readGroup(person, groupId) : null;
    if (!group) notFound();
    const people = otherPeopleInGroup(group, person.userId);
    const initialPerson = people.find((member) => member.userId === to) ?? null;
    const back: BackLinkTarget = initialPerson
      ? { href: `/groups/${groupId}/people/${initialPerson.userId}`, parent: initialPerson.name }
      : { href: `/groups/${groupId}`, parent: group.name };
    return { person, group, people, initialPersonId: initialPerson?.userId ?? null, back };
  },
);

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
            printers: group.printers.map((printer) => ({
              id: printer.id,
              memberUserIds: printer.members.map((member) => member.userId),
            })),
            people: otherPeopleInGroup(group, person.userId),
          })),
        }}
        ownPhotos={<OwnPhotos photos={photos} />}
      />
    </div>
  );
}
