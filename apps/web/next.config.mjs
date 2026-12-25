// The reference raster is shared with the ESP32 bench outside the Next.js app.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import createMDX from "@next/mdx";

const require = createRequire(import.meta.url);
const withMDX = createMDX({
  options: {
    remarkPlugins: [require.resolve("remark-gfm")],
  },
});

const nextConfig = {
  pageExtensions: ["ts", "tsx", "md", "mdx"],
  agentRules: false,
  cacheComponents: true,
  partialPrefetching: true,
  devIndicators: false,
  transpilePackages: ["@receipty/shared"],
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  outputFileTracingIncludes: {
    "/dev/printers/api": ["../../firmware/fixtures/raster.escpos", "./fixtures/hosted-qr.escpos"],
    // The slip renderer reads its WOFF fonts from disk across API routes, MCP, device poll, and Server Actions.
    "/**/*": ["./lib/print/fonts/*.woff"],
  },
  // The service worker for notifications, with the headers Next's progressive web app guide gives:
  // always fetched fresh, and allowed to run only this site's own scripts.
  async headers() {
    return [
      {
        // Exclude /api/device/* (fixed 2048-byte ESP32 HTTP header buffer) and /sw.js.
        source: "/((?!api/device(?:/|$)|sw\\.js$).*)",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, nosnippet, noimageindex" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(self), payment=(), usb=()" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  }
};

export default withMDX(nextConfig);
