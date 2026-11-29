import { redirect } from "next/navigation";
import { connection } from "next/server";
import { prototypeEnabled } from "@/lib/printer-environment";
import { AccountScreen } from "@/components/household/screens";
import { Account } from "@/components/printswarm/settings";
export const metadata = { title: "Account" };
export default async function Page({ searchParams }: PageProps<"/account">) {
  await connection();
  if (!prototypeEnabled()) return <AccountScreen />;
  const { scenario, mode, viewer } = await searchParams;
  if (scenario === "guest" && (mode ?? process.env.PRINTSWARM_MODE) !== "service") {
    const guest = new URLSearchParams({ scenario });
    if (typeof viewer === "string") guest.set("viewer", viewer);
    redirect("/?" + guest);
  }
  return <Account />;
}
