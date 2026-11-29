import { requirePrototype } from "@/lib/prototype/route";
import { PageHeader, Workspace } from "@/components/printswarm/shell-parts";
import { Slip } from "@/components/printswarm/slip";
import { slipGallery } from "@/lib/prototype/slip-gallery";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Slip gallery" };
export default async function SlipGallery() {
  await requirePrototype();
  return (
    <Workspace>
      <PageHeader title="Slip gallery" />
      <div className="content gallery">
        {slipGallery.map((item) => (
          <section key={item.name}>
            <h2>{item.name}</h2>
            <div
              className="gallery-paper"
              tabIndex={0}
              role="region"
              aria-label={item.name + " at 576 dots"}
            >
              <Slip document={item.document} openCodes />
            </div>
          </section>
        ))}
      </div>
    </Workspace>
  );
}
