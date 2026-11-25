// The reference raster is shared with the ESP32 bench outside the Next.js app.
import { fileURLToPath } from "node:url";
export default {
  agentRules: false,
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  outputFileTracingIncludes: {
    "/dev/printers/api": ["../../firmware/fixtures/raster.escpos", "./fixtures/hosted-qr.escpos"]
  }
};
