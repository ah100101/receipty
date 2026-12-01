// The reference raster is shared with the ESP32 bench outside the Next.js app.
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
const localEnvironment = fileURLToPath(new URL("../../.env.local", import.meta.url));
if (!process.env.VERCEL && existsSync(localEnvironment)) process.loadEnvFile(localEnvironment);

const nextConfig = {
  agentRules: false,
  cacheComponents: true,
  partialPrefetching: true,
  devIndicators: false,
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  outputFileTracingIncludes: {
    "/dev/printers/api": ["../../firmware/fixtures/raster.escpos", "./fixtures/hosted-qr.escpos"],
    // The slip renderer reads its fonts from disk at request time.
    "/api/v1/print-jobs": ["./lib/print/fonts/*.woff"],
    "/api/v1/print-previews": ["./lib/print/fonts/*.woff"]
  }
};

export default nextConfig;
