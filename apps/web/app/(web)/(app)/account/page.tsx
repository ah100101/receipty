import { Suspense } from "react";
import { AccountScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Account" };

export default function Page() {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <AccountScreen />
    </Suspense>
  );
}
