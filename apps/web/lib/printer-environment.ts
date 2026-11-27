import { createHash } from "node:crypto";

export function printerScope(): string | undefined {
  if (process.env.VERCEL_ENV === "preview") {
    const id = process.env.VERCEL_DEPLOYMENT_ID;
    if (!id) throw new Error("Preview requires VERCEL_DEPLOYMENT_ID");
    return "ps_preview_" + createHash("sha256").update(id).digest("hex").slice(0, 32);
  }
  if (!process.env.VERCEL_ENV && !process.env.VERCEL && process.env.PRINTSWARM_LOCAL_PRINTER === "1"
      && process.env.NODE_ENV !== "production") return "ps_local";
}

export function deviceOrigin(): string {
  if (process.env.VERCEL_ENV === "preview") {
    const host = process.env.VERCEL_URL;
    if (!host || !/^[a-z0-9.-]+$/i.test(host)) throw new Error("Missing preview deployment hostname");
    return "https://" + host;
  }
  if (printerScope() === "ps_local") return "http://localhost:" + (process.env.PORT || "3000");
  const origin = process.env.PRINTSWARM_SERVICE_ORIGIN;
  if (!origin) throw new Error("Device authentication requires PRINTSWARM_SERVICE_ORIGIN");
  return origin;
}

export function prototypeEnabled(): boolean {
  const enabled = process.env.PRINTSWARM_PROTOTYPE === "1";
  if (enabled && process.env.VERCEL_ENV === "production") throw new Error("PRINTSWARM_PROTOTYPE must be disabled in production");
  return enabled;
}
