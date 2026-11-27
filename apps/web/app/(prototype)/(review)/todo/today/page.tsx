import { requirePrototype } from "@/lib/prototype/route";
import { Today } from "@/components/printswarm/today";

export const metadata = { title: "Today · To-do" };
export default async function Page() {
  await requirePrototype();
  return <Today />;
}
