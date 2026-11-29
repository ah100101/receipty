import { requirePrototype } from "@/lib/prototype/route";
import { Digest } from "@/components/printswarm/paper";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Reply digest" };
export default async function Page({ params }: { params: Promise<{ digestCode: string }> }) {
  await requirePrototype();
  return <Digest {...await params} />;
}
