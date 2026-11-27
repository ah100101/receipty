import { requirePrototype } from "@/lib/prototype/route";
import { Todo } from "@/components/printswarm/todo";
export const metadata = { title: "To-do list" };
export default async function Page({
  params,
}: {
  params: Promise<{ printerId: string; listId: string }>;
}) {
  await requirePrototype();
  return <Todo {...await params} />;
}
