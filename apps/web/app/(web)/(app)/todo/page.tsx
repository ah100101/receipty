import { Suspense } from "react";
import { ListTodo } from "lucide-react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { TodoIndexSkeleton } from "@/components/household/skeletons";
import { TodoIndexContent } from "@/components/household/todo-screens";

export const metadata = { title: "To-do" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="To-do" icon={<ListTodo className="todo-mark" aria-hidden="true" />} />
      <Suspense fallback={<TodoIndexSkeleton />}>
        <TodoIndexContent />
      </Suspense>
    </Workspace>
  );
}
