import { requirePrototype } from "@/lib/prototype/route";
import { Account } from "@/components/printswarm/settings";
export const metadata = { title: "Account" };
export default async function Page() {
  await requirePrototype();
  return <Account />;
}
