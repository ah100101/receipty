import { appManifest } from "@/lib/household/installed-app";

/** The web app manifest, wearing Receipty's mark or a printer's tile. lib/household/installed-app.ts writes it. */
export async function GET(_request: Request, { params }: RouteContext<"/app-manifests/[variant]">) {
  const manifest = appManifest((await params).variant);
  if (!manifest) return new Response("No such app manifest.", { status: 404 });
  return Response.json(manifest, {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=86400" },
  });
}
