import { Suspense } from "react";
import { ListTodo } from "lucide-react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { TodoIndexContent } from "@/components/household/todo-screens";

export const metadata = { title: "To-do" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="To-do" icon={<ListTodo className="todo-mark" aria-hidden="true" />} />
      <Suspense fallback={<ContentPlaceholder />}>
        <TodoIndexContent />
      </Suspense>
    </Workspace>
  );
}
