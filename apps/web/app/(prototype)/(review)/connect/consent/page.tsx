import { requirePrototype } from "@/lib/prototype/route";
import { Consent } from "@/components/printswarm/service";
export const metadata = { title: "Connect Claude Code" };
export default async function Page() {
  await requirePrototype();
  return <Consent  />;
}
