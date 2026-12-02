import { Suspense } from "react";
import { ScreenLoading } from "@/components/household/screens";
import { TodoListScreen } from "@/components/household/todo-screens";

export const metadata = { title: "To-do list" };

type Route = PageProps<"/todo/[listId]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <TodoListScreen listId={(await params).listId} />;
}
