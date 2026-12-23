import Link from "next/link";
import { PrinterTile } from "./identity";
import QRCode from "qrcode";
import { slipIconPaths, stampedDate, type PrintDocument, type PrintElement } from "@receipty/shared/print-document";
import { MotionPhoto } from "./motion-photo";

function QrCodeGraphic({ value, size, marginSize }: { value: string; size: number; marginSize: number }) {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
  const totalModules = modules.size + marginSize * 2;
  let pathData = "";
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (!modules.get(row, column)) continue;
      let runLength = 1;
      while (column + runLength < modules.size && modules.get(row, column + runLength)) runLength++;
      pathData += `M${column + marginSize},${row + marginSize}h${runLength}v1h-${runLength}z`;
      column += runLength - 1;
    }
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${totalModules} ${totalModules}`} shapeRendering="crispEdges" aria-hidden="true">
      <path d={pathData} fill="currentColor" />
    </svg>
  );
}

// A print document drawn as paper on screen, for feeds. It follows the slip's content, not its
// exact dots. The chat's preview pane shows the exact raster before a print.

function Elements({
  elements,
  strip,
  slipJobId,
}: {
  elements: readonly PrintElement[];
  strip: boolean;
  slipJobId?: string;
}) {
  return elements.map((element, index) => {
    switch (element.type) {
      case "divider":
        return element.style === "stars" ? (
          <p key={index} className="paper-divider-stars" aria-hidden="true">
            * * *
          </p>
        ) : (
          <hr key={index} data-style={element.style ?? "dashed"} />
        );
      case "spacer":
        return <div key={index} className="paper-spacer" data-size={element.size ?? "medium"} aria-hidden="true" />;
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
          <dl key={index} className="paper-table" data-style={element.style ?? "plain"}>
            {element.rows.map((row, rowIndex) => (
              <div key={rowIndex}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        );
      case "meter": {
        const clamped = Math.max(0, Math.min(element.max, element.value));
        const ratio = element.max > 0 ? clamped / element.max : 0;
        const pct = Math.round(ratio * 100);
        const style = element.style ?? "bar";
        const meterLabel = `${element.label ?? "Meter"}: ${element.value} of ${element.max}`;
        const starPoints = "12,1 15.2,8.2 23,9 17.2,14.3 18.8,22 12,18.1 5.2,22 6.8,14.3 1,9 8.8,8.2";
        const blockCount = Number.isInteger(element.max) && element.max >= 2 && element.max <= 12 ? element.max : 10;
        const starCount = Number.isInteger(element.max) && element.max >= 1 && element.max <= 10 ? element.max : 5;
        return (
          <div key={index} className="paper-meter" data-style={style}>
            {(element.label || element.valueLabel) && (
              <div className="paper-meter-head">
                <span>{element.label ?? ""}</span>
                <strong>{element.valueLabel ?? ""}</strong>
              </div>
            )}
            {style === "blocks" ? (
              <div className="paper-meter-blocks" role="img" aria-label={meterLabel}>
                {Array.from({ length: blockCount }, (_, i) => (
                  <span key={i} data-filled={i < Math.round(ratio * blockCount) || undefined} />
                ))}
              </div>
            ) : style === "stars" ? (
              <div className="paper-meter-stars" role="img" aria-label={meterLabel}>
                {Array.from({ length: starCount }, (_, i) => {
                  const diff = ratio * starCount - i;
                  const kind = diff >= 0.75 ? "full" : diff >= 0.25 ? "half" : "empty";
                  return (
                    <svg key={i} viewBox="0 0 24 24" aria-hidden="true">
                      {kind === "half" && (
                        <defs>
                          <clipPath id={`paper-star-half-${index}-${i}`}>
                            <rect x="0" y="0" width="12" height="24" />
                          </clipPath>
                        </defs>
                      )}
                      {kind !== "empty" && (
                        <polygon
                          points={starPoints}
                          fill="currentColor"
                          clipPath={kind === "half" ? `url(#paper-star-half-${index}-${i})` : undefined}
                        />
                      )}
                      <polygon points={starPoints} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="miter" />
                    </svg>
                  );
                })}
              </div>
            ) : (
              <div className="paper-meter-track" role="img" aria-label={meterLabel}>
                <div className="paper-meter-fill" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
        );
      }
      case "date":
        return (
          <p key={index} className="paper-date" data-style={element.style ?? "stamp"} data-align={element.align}>
            <span>{stampedDate(element.date)}</span>
          </p>
        );
      case "icon":
        return (
          <p key={index} className="paper-icon" data-size={element.size ?? "medium"} data-align={element.align}>
            <svg viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
              <path d={slipIconPaths[element.icon]} fill="currentColor" fillRule="evenodd" />
            </svg>
          </p>
        );
      case "emphasis":
        return (
          <p
            key={index}
            className="paper-emphasis"
            data-size={element.size}
            data-style={element.style ?? "plain"}
            data-align={element.align}
          >
            {element.text}
          </p>
        );
      case "row":
      case "stack":
        return (
          <div key={index} className={"paper-" + element.type} data-style={element.style ?? "plain"}>
            <Elements elements={element.children} strip={strip} slipJobId={slipJobId} />
          </div>
        );
      case "image":
        return (
          <img
            key={index}
            className="paper-image"
            src={`/media/${element.mediaId}`}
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
          <div key={index} className="paper-qr" data-align={element.align}>
            {/* Every slip link is absolute, as the printer prints it. */}
            <QrCodeGraphic value={element.href} size={58} marginSize={2} />
            <span>{element.label}</span>
          </div>
        );
      case "hidden":
        // Never render hidden payload text inline; link to the slip's page, which checks access.
        return (
          <div key={index} className="paper-qr paper-hidden" data-align={element.align}>
            {slipJobId ? (
              <Link className="paper-hidden-link" href={`/s/${slipJobId}`}>
                {element.label}
              </Link>
            ) : (
              <span>{element.label}</span>
            )}
          </div>
        );
      default: {
        const isDeadline = element.type === "tag" && element.text.startsWith("Replies until ");
        return (
          <p
            key={index}
            className={isDeadline ? "paper-tag deadline" : "paper-" + element.type}
            data-style={"style" in element ? element.style : undefined}
            data-size={"size" in element ? element.size : undefined}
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
  slipJobId,
}: {
  document: PrintDocument;
  printer: { icon: string; color: string } | null;
  slipJobId?: string;
}) {
  const [first, ...rest] = document.elements;
  const named = first.type === "heading" && (!first.style || first.style === "plain") && !first.size && !first.align;
  return (
    <article className="slip" data-theme={document.theme} data-frame={document.frame ?? "none"}>
      {named && (
        <header>
          <strong>{first.text}</strong>
          {printer && <PrinterTile printer={printer} size={20} />}
        </header>
      )}
      <Elements elements={named ? rest : document.elements} strip={document.theme === "strip"} slipJobId={slipJobId} />
    </article>
  );
}
