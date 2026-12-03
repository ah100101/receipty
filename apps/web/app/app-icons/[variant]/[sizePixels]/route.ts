import { appIconPng } from "@/lib/household/installed-app";

/** A home-screen icon: Receipty's mark, or a printer's tile. lib/household/installed-app.ts draws it. */
export async function GET(_request: Request, { params }: RouteContext<"/app-icons/[variant]/[sizePixels]">) {
  const { variant, sizePixels } = await params;
  const png = /^\d+$/.test(sizePixels) ? await appIconPng(variant, Number(sizePixels)) : null;
  if (!png) return new Response("No such app icon.", { status: 404 });
  return new Response(new Uint8Array(png), {
    // The same address always draws the same picture.
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
