import type { MetadataRoute } from "next";
import sharp from "sharp";
import { appMarkPath, printerColors, printerIconPaths, printerIcons } from "@receipty/shared/printer-identity";
import { darkThemeColor } from "./shell-preferences";

// What a phone or computer shows when someone installs Receipty from the browser: the web app
// manifest and the home-screen icon. A person with one printer gets that printer's tile as the
// icon, and anyone else gets Receipty's mark. Next's progressive web app guide describes the manifest:
// https://nextjs.org/docs/app/guides/progressive-web-apps

/** The printer colors as globals.css defines them. A home-screen icon needs them as values. */
const printerColorValues: Record<(typeof printerColors)[number], string> = {
  blue: "#3451d1",
  amber: "#b45309",
  green: "#15803d",
  violet: "#7e3ac2",
  teal: "#0e7490",
  rose: "#be185d",
  olive: "#4d7c0f",
  slate: "#4b5563",
};
const ink = "#1c1b18";
const paper = "#f1ede4";
const slip = "#fffdf8";

/** The icon sizes, in pixels: Apple's home screen takes 180, and the manifest lists 192 and 512. */
export const appIconSizes = [180, 192, 512] as const;

/** Names an app icon in its address: "receipty", or a printer's icon and color, such as "pip-blue". */
export function printerAppIconVariant(printer: { icon: string; color: string }) {
  return `${printer.icon}-${printer.color}`;
}

/** The colors and pixels an app icon variant draws, or null for a name that is not one. */
function appIconDrawing(variant: string) {
  if (variant === "receipty") return { background: ink, foreground: slip, path: appMarkPath, gridCells: 7 };
  const [icon, color, ...rest] = variant.split("-");
  if (rest.length || !printerIcons.includes(icon as never) || !printerColors.includes(color as never)) return null;
  return {
    background: printerColorValues[color as (typeof printerColors)[number]],
    foreground: "#fff",
    path: printerIconPaths[icon as (typeof printerIcons)[number]],
    gridCells: 8,
  };
}

/** A crisp rounded-tile SVG favicon for browser tabs, or null for an unknown variant. */
export function appIconSvg(variant: string): string | null {
  const drawing = appIconDrawing(variant);
  if (!drawing) return null;
  const scale = drawing.gridCells === 7 ? 3 : 2.5;
  const offset = (32 - drawing.gridCells * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
<rect width="32" height="32" rx="9.5" fill="${drawing.background}"/>
<g transform="translate(${offset} ${offset}) scale(${scale})"><path d="${drawing.path}" fill="${drawing.foreground}" fill-rule="evenodd" shape-rendering="crispEdges"/></g>
</svg>`;
}

/** A square PNG of the variant, or null when the variant or size is not one Receipty draws. */
export async function appIconPng(variant: string, sizePixels: number): Promise<Buffer | null> {
  const drawing = appIconDrawing(variant);
  if (!drawing || !appIconSizes.includes(sizePixels as never)) return null;
  // Whole pixels per cell keep the pixel art sharp. The glyph fills about 56% of the square, inside
  // the circle Android may cut an icon to, and phones round the corners themselves.
  const cellPixels = Math.floor((sizePixels * 0.56) / drawing.gridCells);
  const offset = Math.round((sizePixels - cellPixels * drawing.gridCells) / 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePixels}" height="${sizePixels}" viewBox="0 0 ${sizePixels} ${sizePixels}">
<rect width="${sizePixels}" height="${sizePixels}" fill="${drawing.background}"/>
<g transform="translate(${offset} ${offset}) scale(${cellPixels})"><path d="${drawing.path}" fill="${drawing.foreground}" fill-rule="evenodd" shape-rendering="crispEdges"/></g>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** The web app manifest wearing one icon variant, or null for a variant that is not one. */
export function appManifest(variant: string): MetadataRoute.Manifest | null {
  if (!appIconDrawing(variant)) return null;
  return {
    // One app, whichever icon it was installed with.
    id: "/",
    name: "Receipty",
    short_name: "Receipty",
    description: "Chat with your receipt printer and send paper receipts to friends and family.",
    start_url: "/",
    display: "standalone",
    background_color: paper,
    theme_color: darkThemeColor,
    icons: [
      { src: `/app-icons/${variant}/192`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/app-icons/${variant}/512`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/app-icons/${variant}/512`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
