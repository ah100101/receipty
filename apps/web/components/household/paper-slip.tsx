import { PrinterTile } from "@/components/printswarm/identity";
import { PaperCode } from "@/components/printswarm/paper-code";
import { serviceOrigin } from "@/lib/environment";
import type { PrintDocument, PrintElement } from "@/lib/print/document";
import { MotionPhoto } from "./motion-photo";

// A print document drawn as paper on screen, for feeds. It follows the slip's content, not its
// exact dots. The chat's preview pane shows the exact raster before a print.

function Elements({ elements }: { elements: readonly PrintElement[] }) {
  return elements.map((element, index) => {
    switch (element.type) {
      case "divider":
        return <hr key={index} />;
      case "row":
      case "stack":
        return (
          <div key={index} className={"paper-" + element.type}>
            <Elements elements={element.children} />
          </div>
        );
      case "photo":
        return element.clipMediaId ? (
          <MotionPhoto
            key={index}
            photoSrc={`/media/${element.mediaId}`}
            clipSrc={`/media/${element.clipMediaId}`}
            description={element.description}
          />
        ) : (
          // The app's own route checks who may see the photo, so it is not an optimized static image.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={index} className="paper-photo" src={`/media/${element.mediaId}`} alt={element.description} />
        );
      case "qr":
        return (
          <div key={index} className="paper-qr">
            <PaperCode href={element.href} origin={serviceOrigin()} />
            <span>{element.label}</span>
          </div>
        );
      default:
        return (
          <p key={index} className={"paper-" + element.type}>
            {element.text}
          </p>
        );
    }
  });
}

/** `printer` is the sending printer, whose tile sits beside the slip's first line. */
export function PaperSlip({
  document,
  printer,
}: {
  document: PrintDocument;
  printer: { icon: string; color: string } | null;
}) {
  const [first, ...rest] = document.elements;
  const named = first.type === "heading";
  return (
    <article className="slip" data-theme={document.theme}>
      {named && (
        <header>
          <strong>{first.text}</strong>
          {printer && <PrinterTile printer={printer} size={20} />}
        </header>
      )}
      <Elements elements={named ? rest : document.elements} />
    </article>
  );
}
