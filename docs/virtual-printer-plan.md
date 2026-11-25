# Develop with virtual printers

Start the app and open `/dev/printers` in a second tab on the same deployment. Each virtual printer has its own signed device identity. It talks to the normal device HTTP routes and Vercel Queues. A receipt appears after the bridge accepts the bytes. Click the paper to download a PNG.

## Local development

1. Install Node 24, pnpm 10 and the Vercel CLI. Run `pnpm install --frozen-lockfile`. Link the checkout to the intended Vercel project with `vercel link`.
2. Run `pnpm dev:printers`. It pulls the linked project's development OIDC token and starts Next.js and a loopback-only embedded PostgreSQL database. Local simulator data persists under the gitignored `dist/local-printers`. The launcher supplies its own database URLs. Your usual root `.env.local` can still point to the physical bench. Restart the launcher to refresh an expired development token.
3. Open `http://localhost:3417/dev/printers`. Select **Start printer**, then **Print QR receipt**. The port is configurable with `PORT`. A second tab can drive a second selected printer.
4. Choose **Pause polling** or close the tab to take the bridge offline after its in-flight cycle. **Printer conditions** exercises disconnects, held paper, and lost acknowledgments. The tab polls about every five seconds, subject to browser throttling. Opening the same origin in the same browser restores its printer list.

Internet access and Vercel Queues are required for delivery. Run `pnpm test:printers` for offline raster, framing, enrollment and transfer tests.

## Protected Vercel previews

Use a trusted preview with Deployment Protection enabled. Set Preview's `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to the pooled and direct connections for the **same non-production Neon database**. Enable Vercel system environment variables and the automation bypass. Preview builds run migrations in a schema derived from the immutable deployment ID. A new build starts fresh. Several builds can safely exercise the same device UUID because both the registration table and queue topic are deployment-specific. Each queue operation also supplies the deployment ID. Production keeps its existing device tables, topics and deployment-independent delivery.

Open the deployment's `/dev/printers`. The page uses the exact deployment host for signing and server-side device requests. Browser navigation through a branch alias resolves to that deployment. Every hosted device request carries the automation bypass, including calls expected to fail device authentication. The operator reaches the protected page through Vercel. Each browser receives an opaque HTTP-only owner cookie scoped to the printer tool. Only its hash is stored. This is a development control for trusted preview users. Simulator keys, grants and session tokens live in the test database. Keep untrusted PR code away from these credentials. The production page and simulator operations return 404.

A preview schema persists in Neon after its Vercel deployment expires. Delete the disposable Neon branch when retiring a PR that has its own branch. If using one long-lived test branch, retire only the schemas corresponding to retired deployment IDs. A schema is named `ps_preview_` followed by the first 32 hex characters of SHA-256 of the full deployment ID. The application creates no production simulator tables.

## What matches the board

| Behavior | Implementation and test |
| --- | --- |
| Fresh enrollment | Challenge first. On 401 with an outstanding grant, enroll, challenge again and sign for a session. Retry with the same key after a lost enrollment response. On device HTTP 401 clear the session and renew on the next cycle. |
| Downloads | Send HTTP/1.0, retain wire headers, verify TLS on preview, refuse redirects, check MIME, encoding, declared byte count and lease. Feed the printer complete writes of at most 1,024 bytes. Early EOF after 1,500 of 2,048 bytes leaves 1,024 accepted. |
| Queue recovery | Persist each accepted copy before acknowledgment. Drop the request and the original job can produce a second copy after the two-minute lease. Lose the response after the service accepted the acknowledgment and the queue stays empty. With the bridge offline a 60-second test job expires and a seven-day job remains. |
| Paper | The interpreter supports the current initialization, unscaled GS v 0 rasters, printable ASCII, line feeds and full cut. Raster pixels are exact. Native text uses an approximate font and the view models feed distance. Unsupported commands report a byte offset. The transport may already have acknowledged an unsupported receipt. |
| Hardware boundary | A full accepted short slip can wait behind an open lid or missing paper. USB enumeration, printer buffers across arbitrary power failures, cutter jams, darkness, Wi-Fi and OTA require the real device. Browser polling and outage timing do not certify firmware backoff or hardware uptime. |

## Run the end-to-end checks

From `apps/web`, run `node scripts/verify-virtual-printer.mjs http://localhost:3417 --faults` against the local server. The hosted version takes the exact deployment origin as its argument. Set `PRINTSWARM_VERIFIED_PREVIEW_ORIGIN` to the deployment you verified belongs to your Vercel project, and load the bypass from the gitignored environment. The tests create disposable virtual printers and poll their queues. Allow three minutes for real lease expiry. Omit `--faults` for one raster and QR test.

```sh
cd apps/web
PRINTSWARM_VERIFIED_PREVIEW_ORIGIN="$PREVIEW_ORIGIN" \
  node --env-file=../../.env.local scripts/verify-virtual-printer.mjs "$PREVIEW_ORIGIN" --faults
```

For the two-deployment check, preissue independently generated, ten-minute grants for the same test UUID in the two isolated preview registration tables. Enable the fixed bench publisher only for those test deployments. Run `node scripts/verify-preview-isolation.mjs ORIGIN_A ORIGIN_B` with the bypass, bench publisher key, `PRINTSWARM_ISOLATION_DEVICE_ID` and `PRINTSWARM_ISOLATION_GRANT_A` / `_B` supplied through the operator environment. Both identities must print their own receipt. Verify denial of cross-deployment sessions, job downloads and acknowledgment of a live lease before the intended device acknowledges it.

## Reference and release checks

The source fixtures are the [eight-band raster](../firmware/fixtures/raster.escpos) and the [original marked QR slip](../apps/web/fixtures/hosted-qr.escpos). The latter is exactly 84,748 bytes, SHA-256 `56eea214140b6fab486087dfecf874192cc3e4a8b0a95dabccbb7cfdcd212c1e`. The end-to-end check compares accepted SHA-256, all 589,824 band pixels, the QR decoded by an independent reader, and the cut position. A hand-specified asymmetric raster checks bit order independently of the large fixture.

Use virtual printers for app work. For receipt encoding, device protocol or firmware changes, send the same fixture through the installed board and inspect the paper. Record the build under test. An immutable Vercel URL serves its original API revision. To qualify successive service revisions against a single board, provision a stable protected bench origin once and record which deployment it points to for each test. The November 24 comparison used the existing installed firmware and its original protected device endpoint. It qualifies receipt output and the virtual bridge against the recorded desk behavior. The checked-in v0.1 bundle uses the earlier bearer protocol. [Bench evidence and firmware hashes](bench.md#virtual-and-physical-receipt-comparison)
