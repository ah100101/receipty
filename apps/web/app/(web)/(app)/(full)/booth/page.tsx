import { Suspense } from "react";
import { Images } from "lucide-react";
import { StandaloneBoothContent } from "@/components/household/booth-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { BoothSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Photo Booth" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Photo Booth" icon={<Images className="todo-mark" aria-hidden="true" />} />
      <Suspense fallback={<BoothSkeleton />}>
        <StandaloneBoothContent />
      </Suspense>
    </Workspace>
  );
}
