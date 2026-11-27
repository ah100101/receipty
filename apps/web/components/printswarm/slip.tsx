import { QRCodeSVG } from "qrcode.react";
import type { PaperElement, PrintDocument } from "@/lib/prototype/print-document";
import { printers, type Printer } from "@/lib/prototype/fixtures";
import { PrinterTile } from "./identity";
import { ReviewLink } from "./review";

function Elements({ elements, origin }: { elements: PaperElement[]; origin: string }) {
  return elements.map((element,index) => {
    switch (element.type) {
      case "divider": return <hr key={index} />;
      case "row": case "stack": return <div key={index} className={"paper-" + element.type}><Elements elements={element.children} origin={origin} /></div>;
      case "photo": return element.src ? <img className="paper-photo" key={index} src={element.src} width="320" height="240" alt={element.description} /> : <div className="frame-placeholder" key={index}>{element.description}</div>;
      case "qr": {
        const content = <><QRCodeSVG value={new URL(element.href, origin).href} size={58} marginSize={2} /><span>{element.label}</span></>;
        return element.href.startsWith("/") ? <ReviewLink key={index} className="paper-qr" href={element.href}>{content}</ReviewLink> : <a key={index} className="paper-qr" href={element.href}>{content}</a>;
      }
      default: return <p key={index} className={"paper-" + element.type}>{element.text}</p>;
    }
  });
}
export function Slip({ document, draft, printer, origin = process.env.NEXT_PUBLIC_REVIEW_ORIGIN! }: { document: PrintDocument; draft?: boolean; printer?: Printer; origin?: string }) {
  const sender = printer ?? printers.find(item => item.id === document.printerId);
  return <article className="slip" data-draft={draft}><header><strong>{document.title}</strong>{sender && <PrinterTile printer={sender} size={20} />}</header><p>{document.audience}</p><hr/><Elements elements={document.elements} origin={origin} /></article>;
}
