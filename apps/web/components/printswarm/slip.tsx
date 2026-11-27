import { PaperCode } from "./paper-code";
import type { PaperElement, PrintDocument } from "@/lib/prototype/print-document";
import { type Printer } from "@/lib/prototype/fixtures";
import { PrinterTile } from "./identity";
import { PaperPrinter, ReviewLink } from "./review";

function Elements({
  elements,
  origin,
  openCodes,
}: {
  elements: PaperElement[];
  origin: string;
  openCodes?: boolean;
}) {
  return elements.map((element, index) => {
    switch (element.type) {
      case "divider":
        return <hr key={index} />;
      case "row":
      case "stack":
        return (
          <div key={index} className={"paper-" + element.type}>
            <Elements elements={element.children} origin={origin} openCodes={openCodes} />
          </div>
        );
      case "photo":
        return element.src ? (
          <img
            loading="lazy"
            className="paper-photo"
            key={index}
            src={element.src}
            width="320"
            height="240"
            alt={element.description}
          />
        ) : (
          <div className="frame-placeholder" key={index}>
            {element.description}
          </div>
        );
      case "qr": {
        const content = (
          <>
            <PaperCode href={element.href} origin={origin} />
            <span>{element.label}</span>
          </>
        );
        if (!openCodes && element.href.startsWith("/"))
          return (
            <div key={index} className="paper-qr">
              {content}
            </div>
          );
        return element.href.startsWith("/") ? (
          <ReviewLink key={index} className="paper-qr" href={element.href}>
            {content}
          </ReviewLink>
        ) : (
          <a key={index} className="paper-qr" href={element.href}>
            {content}
          </a>
        );
      }
      default:
        return (
          <p key={index} className={"paper-" + element.type}>
            {element.text}
          </p>
        );
    }
  });
}
export function Slip({
  document,
  draft,
  printer,
  openCodes,
  origin = process.env.NEXT_PUBLIC_REVIEW_ORIGIN!,
}: {
  document: PrintDocument;
  draft?: boolean;
  printer?: Pick<Printer, "color" | "icon">;
  openCodes?: boolean;
  origin?: string;
}) {
  return (
    <article className="slip" data-draft={draft} data-theme={document.theme}>
      <header>
        <strong>{document.title}</strong>
        {printer ? (
          <PrinterTile printer={printer} size={20} />
        ) : (
          <PaperPrinter printerId={document.printerId} />
        )}
      </header>
      <p>{document.audience}</p>
      <hr />
      <Elements elements={document.elements} origin={origin} openCodes={openCodes} />
    </article>
  );
}
