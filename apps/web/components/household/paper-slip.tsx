import { PrinterTile } from "./identity";
import { printerIconPaths } from "@receipty/shared/printer-identity";
import { QRCodeSVG } from "qrcode.react";
import { stampedDate, type PrintDocument, type PrintElement } from "@receipty/shared/print-document";
import { MotionPhoto } from "./motion-photo";

// A print document drawn as paper on screen, for feeds. It follows the slip's content, not its
// exact dots. The chat's preview pane shows the exact raster before a print.

function Elements({ elements, strip }: { elements: readonly PrintElement[]; strip: boolean }) {
  return elements.map((element, index) => {
    switch (element.type) {
      case "divider":
        return <hr key={index} data-style={element.style ?? "dashed"} />;
      case "list": {
        const items = element.items.map((item, itemIndex) => {
          const text = typeof item === "string" ? item : item.text;
          const done = typeof item !== "string" && item.done;
          return <li key={itemIndex}>{element.style === "checkbox" ? `${done ? "[x]" : "[ ]"} ${text}` : text}</li>;
        });
        return element.style === "numbered" ? (
          <ol key={index} className="paper-list">
            {items}
          </ol>
        ) : (
          <ul key={index} className="paper-list" data-style={element.style}>
            {items}
          </ul>
        );
      }
      case "table":
        return (
          <dl key={index} className="paper-table">
            {element.rows.map((row, rowIndex) => (
              <div key={rowIndex}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        );
      case "date":
        return (
          <p key={index} className="paper-date" data-align={element.align}>
            <span>{stampedDate(element.date)}</span>
          </p>
        );
      case "icon":
        return (
          <p key={index} className="paper-icon" data-align={element.align}>
            <svg viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
              <path d={printerIconPaths[element.icon]} fill="currentColor" fillRule="evenodd" />
            </svg>
          </p>
        );
      case "emphasis":
        return (
          <p key={index} className="paper-emphasis" data-size={element.size} data-align={element.align}>
            {element.text}
          </p>
        );
      case "row":
      case "stack":
        return (
          <div key={index} className={"paper-" + element.type}>
            <Elements elements={element.children} strip={strip} />
          </div>
        );
      case "image":
        return (
          <img
            key={index}
            className="paper-photo"
            src={`/media/${element.mediaId}`}
            width={480}
            height={640}
            loading="lazy"
            alt={element.alt}
          />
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
            width={strip ? 528 : 480}
            height={strip ? 528 : 640}
            loading="lazy"
            alt={element.description}
          />
        );
      case "qr":
        return (
          <div key={index} className="paper-qr">
            {/* Every slip link is absolute, as the printer prints it. */}
            <QRCodeSVG value={element.href} size={58} marginSize={2} bgColor="transparent" fgColor="#1c1b18" aria-hidden="true" />
            <span>{element.label}</span>
          </div>
        );
      case "hidden":
        // Feeds show slips the app writes, which hide nothing. A hidden message opens only on its slip's page.
        throw new Error("A slip with a hidden message cannot be shown in a feed");
      default: {
        const isDeadline = element.type === "tag" && element.text.startsWith("Replies until ");
        return (
          <p
            key={index}
            className={isDeadline ? "paper-tag deadline" : "paper-" + element.type}
            data-style={"style" in element ? element.style : undefined}
            data-align={element.align}
          >
            {element.text}
          </p>
        );
      }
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
      <Elements elements={named ? rest : document.elements} strip={document.theme === "strip"} />
    </article>
  );
}
