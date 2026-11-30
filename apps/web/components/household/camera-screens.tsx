import Link from "next/link";
import { notFound } from "next/navigation";
import { readGroup } from "@/lib/household/groups";
import { memberPrinters } from "@/lib/household/membership";
import { requireFullModePerson } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { listOwnPhotos } from "@/lib/media/media";
import { CameraCapture } from "./camera-capture";
import { Screen } from "./screens";

// The Camera takes one photo at a time for a group, someone in it, or the person's own printer.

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
            {/* The app's own route checks who may see the photo. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/media/${photo.mediaId}`} alt={`Photo from ${photo.createdAt.toDateString()}`} width={96} height={72} />
          </a>
        ))}
      </div>
    </section>
  );
}

export async function GroupCameraScreen({ groupId, to }: { groupId: string; to: string | string[] | undefined }) {
  const person = await requireFullModePerson();
  const group = uuidPattern.test(groupId) ? await readGroup(person, groupId) : null;
  if (!group) notFound();
  const people = [...new Map(group.printers.flatMap((printer) => printer.members).map((member) => [member.userId, member])).values()]
    .filter((member) => member.userId !== person.userId)
    .sort((first, second) => first.name.localeCompare(second.name));
  const initialPersonId = people.find((member) => member.userId === to)?.userId ?? null;
  const returnPath = initialPersonId ? `/groups/${groupId}/people/${initialPersonId}` : `/groups/${groupId}`;
  return (
    <Screen title="Camera">
      <CameraCapture
        returnPath={returnPath}
        destination={{
          kind: "group",
          groupId,
          groupName: group.name,
          printers: group.printers.map((printer) => ({ id: printer.id, memberUserIds: printer.members.map((member) => member.userId) })),
          people,
          initialPersonId,
        }}
      />
      <OwnPhotos userId={person.userId} />
      <Link className="text-link" href={returnPath}>
        Back to {initialPersonId ? people.find((member) => member.userId === initialPersonId)?.name : group.name}
      </Link>
    </Screen>
  );
}

export async function PrinterCameraScreen({ printerId }: { printerId: string }) {
  const person = await requireFullModePerson();
  const [printer] = uuidPattern.test(printerId) ? await memberPrinters(person.userId, printerId) : [];
  if (!printer) notFound();
  const returnPath = `/printers/${printerId}/console`;
  return (
    <Screen title="Camera">
      <CameraCapture returnPath={returnPath} destination={{ kind: "printer", printerId, printerName: printer.name }} />
      <OwnPhotos userId={person.userId} />
      <Link className="text-link" href={returnPath}>
        Back to {printer.name}
      </Link>
    </Screen>
  );
}
