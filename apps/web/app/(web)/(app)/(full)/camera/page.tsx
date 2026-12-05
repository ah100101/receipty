import { Suspense } from "react";
import { Camera } from "lucide-react";
import { StandaloneCameraContent } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { CameraSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Camera" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Camera" icon={<Camera className="todo-mark" aria-hidden="true" />} />
      <Suspense fallback={<CameraSkeleton of="standalone" />}>
        <StandaloneCameraContent />
      </Suspense>
    </Workspace>
  );
}
