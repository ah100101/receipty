import { requirePrototype } from "@/lib/prototype/route";
import { PageHeader, Workspace } from "@/components/printswarm/shell-parts";
import { Slip } from "@/components/printswarm/slip";
import { slipGallery } from "@/lib/prototype/slip-gallery";
import { ReviewLink } from "@/components/printswarm/review";
export const metadata = { title: "Slip gallery" };
export default async function SlipGallery() {
  await requirePrototype();
  return (
    <Workspace
      rail={
        <>
          <h2>Review a paper flow</h2>
          <ReviewLink className="text-link" href="/claim/kitchen">
            Unbox a printer
          </ReviewLink>
          <ReviewLink className="text-link" href="/reply/market">
            Reply to a kitchen slip
          </ReviewLink>
          <ReviewLink className="text-link" href="/reply/book">
            Open Morgan’s slip
          </ReviewLink>
          <ReviewLink className="text-link" href="/digest/supper">
            Open the sender’s digest · Jo or Sam
          </ReviewLink>
          <ReviewLink className="text-link" href="/keepsake/kitchen">
            Download a keepsake
          </ReviewLink>
        </>
      }
    >
      <PageHeader title="Slip gallery" subtitle="13 print documents · 576-dot paper" />
      <div className="content gallery">
        {slipGallery.map((item) => (
          <section key={item.name}>
            <h2>{item.name}</h2>
            <div className="gallery-paper" tabIndex={0} role="region" aria-label={item.name+" at 576 dots"}>
              <Slip document={item.document} openCodes />
            </div>
          </section>
        ))}
      </div>
    </Workspace>
  );
}
