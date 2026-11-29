import { requirePrototype } from "@/lib/prototype/route";
import { Consent } from "@/components/printswarm/service";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Connect Claude Code" };
export default async function Page() {
  await requirePrototype();
  return <Consent />;
}
