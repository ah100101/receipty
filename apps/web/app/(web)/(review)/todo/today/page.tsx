import { requirePrototype } from "@/lib/prototype/route";
import { Today } from "@/components/printswarm/today";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Today · To-do" };
export default async function Page() {
  await requirePrototype();
  return <Today />;
}
