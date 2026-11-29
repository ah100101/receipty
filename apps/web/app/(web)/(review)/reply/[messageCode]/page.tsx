import { requirePrototype } from "@/lib/prototype/route";
import { Reply } from "@/components/printswarm/paper";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Paper reply" };
export default async function Page({ params }: { params: Promise<{ messageCode: string }> }) {
  await requirePrototype();
  return <Reply {...await params} />;
}
