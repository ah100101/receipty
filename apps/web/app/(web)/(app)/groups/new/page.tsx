import { Suspense } from "react";
import { GroupEntryScreen } from "@/components/household/group-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Groups" };

export default function Page() {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <GroupEntryScreen />
    </Suspense>
  );
}
