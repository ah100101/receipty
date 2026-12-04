import { Suspense } from "react";
import { Workspace } from "@/components/household/page-frame";
import { TodoListSkeleton } from "@/components/household/skeletons";
import { TodoListScreen } from "@/components/household/todo-screens";

export const metadata = { title: "To-do list" };

export default function Page({ params }: PageProps<"/todo/[listId]">) {
  return (
    <Workspace>
      <Suspense fallback={<TodoListSkeleton />}>
        <TodoListScreen address={params} />
      </Suspense>
    </Workspace>
  );
}
