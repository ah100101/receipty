import { requirePrototype } from "@/lib/prototype/route";
import { PageHeader, Workspace } from "@/components/printswarm/shell-parts";
import { Slip } from "@/components/printswarm/slip";
import { fixtureFeed, recipe } from "@/lib/prototype/fixtures";
export const metadata = { title: "Slip gallery" };
export default async function SlipGallery() {
  await requirePrototype();
  return <Workspace rail={<><h2>On the roll</h2><Slip document={recipe}/><p className="text-meta">58 mm preview · 576 dots on paper</p></>}><PageHeader title="Slip gallery" subtitle="Print documents at their paper width."/><div className="content gallery">{fixtureFeed.map(item => <section key={item.id}><h2>{item.document.title}</h2><Slip document={item.document}/></section>)}</div></Workspace>;
}
