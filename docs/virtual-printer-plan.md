# Develop with virtual printers

A virtual printer is a software board for local development and for previews. It holds its own signed device identity and talks to the same device routes as the ESP32. A receipt appears after the bridge accepts the bytes. Click the paper to download a PNG.

## Run it

1. Install Node 24 and pnpm 10, then run `pnpm install --frozen-lockfile`.
2. Run `pnpm dev:printers`. It starts Next.js and a loopback-only embedded PostgreSQL database. It needs no Vercel login and no internet connection. Local data persists under the gitignored `dist/local-printers`. The launcher supplies its own database URLs and service origin, so your root `.env.local` can still point at the hosted service.
3. Open `http://localhost:3417/dev/printers`. Select **Start printer**, then **Print QR receipt**. The port is configurable with `PORT`. A second tab can drive a second selected printer.
4. Choose **Pause polling** or close the tab to take the bridge offline after its in-flight cycle. **Printer conditions** exercises disconnects, held paper, and lost acknowledgments. The tab polls about every five seconds, subject to browser throttling. Opening the same origin in the same browser restores its printer list.

`pnpm dev:household` runs the same setup with the live sign-in and household screens, so you can claim a virtual printer, create a script token and print through the REST API.

Virtual printers are enabled by `PRINTSWARM_VIRTUAL_PRINTERS=1`, which the launcher sets. They can enroll devices without an operator, so the service refuses to start them in production. On a preview they are at `/dev/printers` on the branch URL. [Test a pull request on its preview](workflows.md#test-a-pull-request-on-its-preview)

## What matches the board

| Behavior | Implementation and test |
| --- | --- |
| Fresh enrollment | Challenge first. On 401 with an outstanding grant, enroll, challenge again and sign for a session. Retry with the same key after a lost enrollment response. On device HTTP 401 clear the session and renew on the next cycle. |
| Downloads | Send HTTP/1.0, retain wire headers, refuse redirects, check MIME, encoding, declared byte count and lease. Feed the printer complete writes of at most 1,024 bytes. Early EOF after 1,500 of 2,048 bytes leaves 1,024 accepted. |
| Lost acknowledgments | Persist each accepted copy before acknowledgment. Drop the request and the original job can produce a second copy after the two-minute lease. Lose the response after the service accepted the acknowledgment and the next poll is empty. With the bridge offline a 60-second test job expires and a seven-day job remains. |
| Paper | The interpreter supports the current initialization, unscaled GS v 0 rasters, printable ASCII, line feeds and full cut. Raster pixels are exact. Native text uses an approximate font and the view models feed distance. Unsupported commands report a byte offset. The transport may already have acknowledged an unsupported receipt. |
| Hardware boundary | A full accepted short slip can wait behind an open lid or missing paper. USB enumeration, printer buffers across arbitrary power failures, cutter jams, darkness, Wi-Fi and OTA require the real device. Browser polling and outage timing do not certify firmware backoff or hardware uptime. |

## Run the end-to-end checks

With `pnpm dev:printers` running, run `node scripts/verify-virtual-printer.mjs http://localhost:3417 --faults` from `apps/web`. The checks create disposable virtual printers and poll for their jobs. Allow three minutes for real lease expiry. Omit `--faults` for one raster and QR test. Run `pnpm test:printers` for offline raster, framing, enrollment and transfer tests.

## Reference receipts

The source fixtures are the [eight-band raster](../firmware/fixtures/raster.escpos) and the [original marked QR slip](../apps/web/fixtures/hosted-qr.escpos). The latter is exactly 84,748 bytes, SHA-256 `56eea214140b6fab486087dfecf874192cc3e4a8b0a95dabccbb7cfdcd212c1e`. The end-to-end check compares accepted SHA-256, all 589,824 band pixels, the QR decoded by an independent reader, and the cut position. A hand-specified asymmetric raster checks bit order independently of the large fixture.

Use virtual printers for app work. For receipt encoding, device protocol or firmware changes, send a slip through the installed board and inspect the paper. Record the build under test. The November 24 comparison qualifies receipt output and the virtual bridge against the recorded desk behavior. The checked-in v0.1 bundle uses the earlier bearer protocol. [Bench evidence and firmware hashes](bench.md#virtual-and-physical-receipt-comparison)
