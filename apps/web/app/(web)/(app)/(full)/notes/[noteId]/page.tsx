import { Suspense } from "react";
import { NoteScreen } from "@/components/household/note-screens";
import { Workspace } from "@/components/household/page-frame";
import { NoteDetailSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Note" };

export default function Page({ params }: PageProps<"/notes/[noteId]">) {
  return (
    <Workspace>
      <Suspense fallback={<NoteDetailSkeleton />}>
        <NoteScreen address={params} />
      </Suspense>
    </Workspace>
  );
}
