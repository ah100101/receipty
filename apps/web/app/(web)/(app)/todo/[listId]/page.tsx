import { Suspense } from "react";
import { PagePlaceholder, Workspace } from "@/components/household/page-frame";
import { TodoListScreen } from "@/components/household/todo-screens";

export const metadata = { title: "To-do list" };

export default function Page({ params }: PageProps<"/todo/[listId]">) {
  return (
    <Workspace>
      <Suspense fallback={<PagePlaceholder back={{ href: "/todo", parent: "To-do" }} />}>
        <TodoListScreen address={params} />
      </Suspense>
    </Workspace>
  );
}
