import { PrinterTile } from "./identity";
import { QRCodeSVG } from "qrcode.react";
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
          <img
            key={index}
            className="paper-photo"
            src={`/media/${element.mediaId}`}
            width="320"
            height="240"
            loading="lazy"
            alt={element.description}
          />
        );
      case "qr":
        return (
          <div key={index} className="paper-qr">
            {/* Every slip link is absolute, as the printer prints it. */}
            <QRCodeSVG value={element.href} size={58} marginSize={2} aria-hidden="true" />
            <span>{element.label}</span>
          </div>
        );
      case "hidden":
        // Feeds show slips the app writes, which hide nothing. A hidden message opens only on its slip's page.
        throw new Error("A slip with a hidden message cannot be shown in a feed");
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
