const glyphs: Record<string, string> = {
  pip: "M1 2h6v4H1zM2 1h1v1H2zm3 0h1v1H5zM2 6h1v1H2zm3 0h1v1H5zM2 3v1h1V3zm3 0v1h1V3z",
  biscuit: "M2 1h4v1h1v4H6v1H2V6H1V2h1zM2 3v1h1V3zm2-1v1h1V2zm1 3v1h1V5z",
  lantern: "M3 0h2v1h1v1H2V1h1zM1 3h6v1H6v2h1v1H1V6h1V4H1zm2 1v2h2V4z",
  fig: "M4 0h2v1H5v2h1v1h1v2H6v1H2V6H1V4h1V3h2zM3 4v1h1V4z",
  folio: "M1 1h3v1h1V1h2v6H5V6H3v1H1z",
  leaf: "M5 1h2v3H6v1H5v1H3v1H1V5h1V3h1V2h2z",
};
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
        <path d={glyphs[printer.icon]} fill="currentColor" fillRule="evenodd" />
      </svg>
    </span>
  );
}
/** A printer introduced at full size, with its name in the printer font, as claiming and welcoming show it. */
export function PrinterHero({ printer }: { printer: { name: string; color: string; icon: string } }) {
  return (
    <div className="printer-hero">
      <PrinterTile printer={printer} size={96} />
      <span className="font-printer">{printer.name}</span>
    </div>
  );
}
/** A group's four tiles in the colours of its printers, repeating them when it has fewer than four. */
/** The group's photo, or a mosaic of its printers' colours. */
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
      {name.slice(0, 1)}
    </span>
  );
}
