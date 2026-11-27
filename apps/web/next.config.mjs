// The reference raster is shared with the ESP32 bench outside the Next.js app.
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
const localEnvironment = fileURLToPath(new URL("../../.env.local", import.meta.url));
if (!process.env.VERCEL && existsSync(localEnvironment)) process.loadEnvFile(localEnvironment);

export default {
  agentRules: false,
  devIndicators: false,
  env: { NEXT_PUBLIC_PRINTSWARM_DEFAULT_MODE: process.env.PRINTSWARM_MODE ?? "full", NEXT_PUBLIC_REVIEW_ORIGIN: process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : "http://localhost:" + (process.env.PORT ?? "3000") },
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  outputFileTracingIncludes: {
    "/dev/printers/api": ["../../firmware/fixtures/raster.escpos", "./fixtures/hosted-qr.escpos"]
  }
};
