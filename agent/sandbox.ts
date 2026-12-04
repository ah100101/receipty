import { DefaultSandbox, defineSandbox } from "eve/sandbox";

// Uses Vercel Sandbox on Vercel (including `vercel dev`) and Docker locally when available.
// Never auto-installs `just-bash`, stops idle sandboxes quickly, and denies outbound sandbox
// egress so all web lookups go through SSRF-checked `web_search` and `web_fetch` in the app runtime.
export const environment = DefaultSandbox.environment({
  idleTimeoutMs: 30_000,
  justBash: { autoInstall: false },
});

export default defineSandbox(() => environment.open({ networkPolicy: "deny-all" }));
