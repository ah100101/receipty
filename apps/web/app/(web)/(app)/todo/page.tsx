import { Suspense } from "react";
import { ScreenLoading } from "@/components/household/screens";
import { TodoIndexScreen } from "@/components/household/todo-screens";

export const metadata = { title: "To-do" };

export default function Page() {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <TodoIndexScreen />
    </Suspense>
  );
}
