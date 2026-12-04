import { appMarkPath, printerIconPaths } from "@receipty/shared/printer-identity";

/** Receipty's mark: a slip drawn in the printer tiles' pixels. */
export function AppMark() {
  return (
    <span aria-hidden="true" className="app-mark">
      <svg viewBox="0 0 7 7" shapeRendering="crispEdges">
        <path d={appMarkPath} fill="currentColor" fillRule="evenodd" />
      </svg>
    </span>
  );
}
export function PrinterTile({
  printer,
  size = 24,
  held = false,
}: {
  printer: { color: string; icon: string };
  size?: 20 | 24 | 28 | 40 | 96;
  held?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="printer-tile"
      data-color={printer.color}
      data-size={size}
      data-held={held}
    >
      <svg viewBox="0 0 8 8" shapeRendering="crispEdges">
        <path d={printerIconPaths[printer.icon as keyof typeof printerIconPaths]} fill="currentColor" fillRule="evenodd" />
      </svg>
    </span>
  );
}
/** A printer's name in Silkscreen lowercase, untranslated: docs/design.md, "Type". */
export function PrinterName({ name }: { name: string }) {
  return (
    <span className="font-printer" translate="no">
      {name}
    </span>
  );
}

/** A printer introduced at full size, with its name in the printer font, as claiming and welcoming show it. */
export function PrinterHero({ printer }: { printer: { name: string; color: string; icon: string } }) {
  return (
    <div className="printer-hero">
      <PrinterTile printer={printer} size={96} />
      <PrinterName name={printer.name} />
    </div>
  );
}
/** The group's photo, or a mosaic of its printers' colours, repeating them when it has fewer than four. */
export function GroupMosaic({ printerColors, photoMediaId }: { printerColors: string[]; photoMediaId: string | null }) {
  if (photoMediaId) return <img className="mosaic" alt="" width="28" height="28" src={`/media/${photoMediaId}`} />;
  return (
    <span className="mosaic" aria-hidden="true">
      {Array.from({ length: 4 }, (_, tile) => (
        <i key={tile} data-color={printerColors[tile % printerColors.length]} />
      ))}
    </span>
  );
}
/** The person's photo, or their initial in their printer's colour. */
export function Avatar({ name, color, photoMediaId }: { name: string; color?: string; photoMediaId: string | null }) {
  return photoMediaId ? (
    <img className="avatar" alt="" width="28" height="28" src={`/media/${photoMediaId}`} />
  ) : (
    <span className="avatar" aria-hidden="true" data-color={color}>
      {Array.from(name)[0]}
    </span>
  );
}
