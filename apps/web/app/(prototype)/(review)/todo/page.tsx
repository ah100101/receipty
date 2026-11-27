import { requirePrototype } from "@/lib/prototype/route";
import { Todo } from "@/components/printswarm/todo";

export const metadata = { title: "To-do" };
export default async function Page() {
  await requirePrototype();
  return <Todo />;
}
