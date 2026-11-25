# Bench friction log

Record what happened, the fix that worked, and anything that still needs physical confirmation. Entries below apply to this Mac, Freenove board and Rongta unit.

| Step | Observation | Resolution or evidence |
| --- | --- | --- |
| Board identification | The reported marking KNK0088A differed from the FNK0099A listing. | The UART probe identified an ESP32-S3 with 8 MB flash and 8 MB PSRAM. The exact printed SKU remains unconfirmed. |
| Printer identification | The listing omitted an exact printer model. Ethernet printing alone gave no USB class information. | macOS enumerated USB ID 0FE6:811E, interface 0, class 7, subclass 1, protocol 2. The ESP32 discovered bulk OUT endpoint 0x01 with a 64-byte packet size. Physical model suffix remains unconfirmed. |
| Cable selection | Both a loose USB-C-to-A cable and the four-pin header adapter ended in USB-A plugs. A second adapter had a USB-A socket. | An A-to-B data cable borrowed from another device plus the USB-C-to-A female adapter worked. Ask what plugs into what before suggesting a purchase. |
| Finding UART | Both board sockets look identical from above. | Shield up and sockets at the bottom, UART is on the right under BOOT / IO0. The left port connects to the printer. |
| VBUS uncertainty | Documentation left open whether this board and adapter would enumerate a self-powered printer. | Direct enumeration, text, cut and raster succeeded with UART power and the Rongta on 24 V. The actual VBUS voltage was never measured. |
| Flash backup | Continuous 8 MB reads failed at 921600 and 460800 baud with packet corruption. | The successful backup used the default 115200 baud, 4 KiB reads, checksums per 64 KiB and a final checksum over all 8 MiB. The entire image matched flash before upload. |
| Raster flow control | USB enumeration and a short text receipt did not exercise sustained transfers. | One 576 × 1024 fixture streamed in 1 KiB chunks, with each transfer completed before the next. All 73,746 bytes were accepted and the operator confirmed all eight bands looked good. Maximum reliable chunk size remains unmeasured. |
| HTTPS bench setup | ISRG Root X2 was absent from this Mac's CA bundle. The tunnel presented a chain that verified to X1. | Selected the trusted X1 certificate. Generate the private build header before compiling the HTTPS environment. |
| Stub response cleanup | An early job-state method shared a name with Python's HTTP handler cleanup hook. The unauthenticated request returned 401 and teardown logged a TypeError. | Renamed the state method and restarted the stub before sending a device job. |
| First remote poll | Wi-Fi association and clock sync succeeded. The Mac reached the ngrok URL, but the ESP32 repeatedly saw TLS EOF before a request reached the stub. | Kept the same queued job. Switched the tunnel to Cloudflare, selected its GTS Root R4 trust anchor and advertised HTTP/1.1 with ALPN. These changes were tested together. |
| HTTPS result | Switching the PlatformIO environment cleaned an old build artifact used by a bench flash precheck. | Checked the connected device's MAC and partition-table checksum before updating its application. The second tunnel completed the download, USB delivery and acknowledgment. Later polls returned 204 and the operator confirmed the receipt printed. |
| First-boot setup | The previous test image baked the operator's home network into the build. A new recipient needs to join Wi-Fi before the renderer can be reached. | The setup build pre-renders the welcome slip on the Mac, opens a password-protected hotspot and serves a local form. The QR decoded from the raster bytes during verification. This board reported 13,701 welcome bytes accepted by USB. |
| Captive portal and reboot | The phone probed extra paths, which the Arduino HTTP library logged as missing handlers before running the captive redirect. | The phone submitted credentials. The job reached delivered, and a physical power cycle produced a saved-network reconnect and an idle poll. No second download occurred. The printed local URL also provides a way to open the form manually. |
| Direct cable and OTA | The borrowed adapter setup left direct C-to-B operation unverified. The old application also needed an OTA-capable baseline and a live endpoint before an update could be offered. | The direct cable enumerated the printer with the previous firmware. One UART installation bootstrapped release 1. Release 2 then installed over HTTPS, reused saved Wi-Fi and printed the labeled receipt through the direct cable. UART power came from the Mac for this run. |
| Self-hosted install | The spike compiled a board-specific setup password, welcome QR and service credentials into each application. Distributing that image would share one board's settings with another. | The self-host installer builds one application and writes a separate device provisioning partition. The local-only command ran successfully on the Freenove, verified the flash writes, enumerated the Rongta and rejoined the previously saved household Wi-Fi. |
| Incorrect Wi-Fi password | The phone stays on the connecting page while the board tries the submitted credentials. | On wall power the form returned after about 25 seconds. The operator corrected the password and received the local confirmation receipt. |
| Clean maintainer checkout | A fresh PlatformIO toolchain invokes pip when installing its bundled esptool dependencies. A uv environment with only PlatformIO failed during that bootstrap. | The source-build script explicitly includes pip. The prebuilt installer has a separate dependency set. |
| Bench power cable | Moving the UART cable between the Mac and wall charger interrupted the phone walkthrough. | Keep Mac USB power for the clean-install walkthrough and record the power source. Standalone charger setup passed on November 19. |
| Local auth check | The Mac had PostgreSQL client tools and a stopped Docker runtime. | The test starts its own loopback PostgreSQL cluster from a locked dev dependency and restores its packaged symlinks on startup. |

## Hosted auth bench

Vercel Authentication on all URLs redirects unauthenticated device requests before the Next.js handlers run. The Mac’s hosted verification command sends the automation bypass as a header only to the configured HTTPS origin and refuses redirects. With that header, the production health check returned 200 and Printswarm independently denied the unsigned poll with 401. The ESP32 firmware currently sends its own device credentials and has no deployment-protection credential.

The signed proof includes the canonical service origin. Pointing a signer at the LAN URL alone produced 401. The bench installer now provisions the hosted signing origin and a separate HTTPS transport origin. The software client and Freenove both authenticated through the relay with the bypass on the Mac. Opening UART on this board can trigger a reset; the explicit reset in the bench notes was timed from the monitor’s reset request.

## Hosted queue bench

The Mac resolved its Bonjour hostname to both loopback and its LAN address. Taking the first IPv4 result prevented the relay from starting. The relay now selects a resolved address assigned to a non-loopback interface.

The Vercel CLI supplied a development-scoped OIDC token even when `vercel env run` loaded production variables. The protected staged function published the fixed bench receipt using its own runtime identity. The operator key stays off the ESP32. Poll peeks with zero visibility timeout so only the download starts the two-minute lease. [Vercel Queues API](https://vercel.com/docs/queues/api)

For the lost-acknowledgment test the relay must drop the request before forwarding it. Dropping only the HTTP response would allow the queue to record success. Use `--drop-first-ack` for one matching delivery. Start the UART monitor before publishing a job if you need its USB byte count. Opening the monitor reset this Freenove during the bench.

The Mac relay set HTTP `Content-Length` on every download. Vercel served the same receipt to an HTTP/1.0 client with a close-delimited body and no length header. The ESP32 reported a successful download with size `-1` and left the job unacknowledged. The service now includes the ESC/POS byte count in `X-Printswarm-Bytes`. The firmware checks that count against HTTP length when both are present, accepts raw unencoded receipt bytes, and acknowledges only after USB accepts the declared length.

The first direct hardware run loaded the Vercel bypass into RAM over UART. A reboot then needed operator input before a test could resume. The explicit test flash now provisions a separate revocable desk-board secret and the target HTTPS origin. Reboots keep using the board’s own signing key and the stored test bypass.

## Rongta power loss

With the Freenove still on Mac power, the Rongta power switch dropped its USB connection. The original board firmware kept polling the queue with the old printer handle. Both the download during the outage and the retry after printer power returned delivered 0 of 55 bytes to USB. Neither attempt was acknowledged. The signed-device polling loop now services USB attach/detach events before polling or taking a lease, releases the disconnected interface and claims the printer again when it returns.

With the Rongta lid open and paper loaded, the API acknowledged the receipt before it appeared on paper. The operator saw exactly one cut slip on closing the lid. Use USB acceptance for the delivery timestamp and a physical observation for the print result. [Lid-open bench](docs/bench.md#receipt-with-the-rongta-lid-open)

The Rongta also accepted a short job with the whole roll removed and the lid closed. The queue was already empty before reload. Reloading produced one marked slip without resubmitting. [Paper-out bench](docs/bench.md#receipt-with-the-rongta-out-of-paper)

At normal speed USB accepted the entire 73,790-byte raster in under one second on retry. To interrupt a known partial transfer by hand, the bench build paced only the first attempt and logged its first successful chunk. A retry starts the receipt from the beginning, so a user may also find paper from the interrupted attempt. [Mid-transfer bench](docs/bench.md#power-loss-during-a-raster-transfer)

## Virtual printer qualification

The original hosted QR is a different payload from the repository’s eight-band raster. Its exact bytes were recovered from the staged bench publisher. The physical board’s provisioned transport host points at a specific deployment, so printing a known fixture there checks paper fidelity while a new preview exercises the candidate service. Record both targets. Build-time migrations also need deployment-specific registration tables when two builds share the same preview database. Queue isolation alone leaves bearer sessions in a shared table. [Comparison](docs/bench.md#virtual-and-physical-receipt-comparison)
