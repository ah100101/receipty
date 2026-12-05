import { appIconPng, appIconSvg } from "@/lib/household/installed-app";

/** A home-screen PNG or rounded-tile SVG favicon: Receipty's mark, or a printer's tile. */
export async function GET(_request: Request, { params }: RouteContext<"/app-icons/[variant]/[sizePixels]">) {
  const { variant, sizePixels } = await params;
  if (sizePixels === "svg") {
    const svg = appIconSvg(variant);
    if (!svg) return new Response("No such app icon.", { status: 404 });
    return new Response(svg, {
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }
  const png = /^\d+$/.test(sizePixels) ? await appIconPng(variant, Number(sizePixels)) : null;
  if (!png) return new Response("No such app icon.", { status: 404 });
  return new Response(new Uint8Array(png), {
    // The same address always draws the same picture.
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
