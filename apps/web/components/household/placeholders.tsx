// The blocks a skeleton is made of. They stay still and are never slip-shaped: docs/design.md, "Loading".

/**
 * Stands in for words still on their way, such as a name, inside the element that will hold them, so
 * the line keeps its height. `width` is about as wide as the words usually are.
 */
export function TextPlaceholder({ width }: { width: string }) {
  return <span className="placeholder text-placeholder" style={{ width }} aria-hidden="true" />;
}

/** A printer tile, avatar or group mosaic still on its way: a block of the same size and shape. */
export function IdentityPlaceholder({
  kind,
  size,
}: {
  kind: "printer-tile" | "avatar" | "mosaic";
  size?: 20 | 24 | 28 | 40 | 96;
}) {
  return <span className={kind + " placeholder"} data-size={size} aria-hidden="true" />;
}
