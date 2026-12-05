import { Suspense } from "react";
import { StickyNote } from "lucide-react";
import { NotesIndexContent } from "@/components/household/note-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { NotesIndexSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Notes" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Notes" icon={<StickyNote className="todo-mark" aria-hidden="true" />} />
      <Suspense fallback={<NotesIndexSkeleton />}>
        <NotesIndexContent />
      </Suspense>
    </Workspace>
  );
}
