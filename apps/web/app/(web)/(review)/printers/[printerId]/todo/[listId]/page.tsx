import { requirePrototype } from "@/lib/prototype/route";
import { Todo } from "@/components/printswarm/todo";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "To-do list" };
export default async function Page({
  params,
}: {
  params: Promise<{ printerId: string; listId: string }>;
}) {
  await requirePrototype();
  return <Todo {...await params} />;
}
