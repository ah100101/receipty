import { requirePrototype } from "@/lib/prototype/route";
import { CameraSession } from "@/components/printswarm/camera";
export const metadata = { title: "Camera" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  return <CameraSession {...await params} kind="camera" />;
}
