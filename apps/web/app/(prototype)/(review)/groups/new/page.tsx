import { requirePrototype } from "@/lib/prototype/route";
import { NewGroup } from "@/components/printswarm/onboarding";
export const metadata = { title: "Create or join a group" };
export default async function Page() {
  await requirePrototype();
  return <NewGroup  />;
}
