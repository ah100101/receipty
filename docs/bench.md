# Printswarm bench bring-up

On this Mac the bench uses PlatformIO Core (`pio`), Python 3, `uvx` for esptool, and the cloudflared CLI for the HTTPS test.

Use the UART port for power, flashing and logs. Keep the Rongta on its own 24 V supply. These steps cover the Freenove ESP32-S3-WROOM Board Lite and the USB receipt printer tested here. [Friction log](#friction-log)

## 1. Identify both devices

1. Connect the powered printer directly to the Mac through its square-ended USB-B data cable. Run `ioreg -p IOUSB -w0`. This unit appears as `USB Receipt Printer`.
2. Hold the ESP32 with the metal shield facing up and both USB-C sockets at the bottom. Connect the **right socket under BOOT / IO0** to the Mac with a data cable. Run `ls /dev/cu.*` and identify the new serial port. Set `PORT` to that path in your terminal. [Freenove wiring photo](https://docs.freenove.com/projects/fnk0099/en/latest/_images/Preface08.png)
3. Run `uvx --from esptool esptool -p "$PORT" flash-id`. The tested chip reports ESP32-S3 with 8 MB flash and 8 MB PSRAM. For the device ID, read its MAC from the same output.

## 2. Save the original firmware

For this 8 MB board, use a new private backup directory and the default serial speed. Keep the verified backup before writing firmware.

```sh
umask 077
backup_dir=$(mktemp -d "$HOME/freenove-backup.XXXXXX")
uvx --from esptool esptool -p "$PORT" read-flash 0 0x800000 "$backup_dir/original.bin" &&
uvx --from esptool esptool -p "$PORT" verify-flash 0 "$backup_dir/original.bin"
```

## 3. Prove USB text and raster printing

1. Leave the UART cable in place. Move the printer cable's rectangular plug into a **USB-C male to USB-A female** adapter. Plug the adapter into the board's **left** socket. The borrowed USB-A to USB-B cable used here worked.
2. From the repository root, run `pio run -d firmware -e freenove-s3 -t upload --upload-port "$PORT"`. A passing receipt reads “Printswarm: hello from ESP32-S3!” and the cutter fires.
3. Run `pio run -d firmware -e freenove-s3-raster -t upload --upload-port "$PORT"`. Check all eight bands and the END footer. The test sends 73,746 bytes in transfers of up to 1,024 bytes. Both local test images print once per boot.

## 4. Pull one receipt over HTTPS

This bench stub serves a single fixed job. It binds to loopback. The temporary tunnel exposes only the stub. The Mac and board need internet access, and the board needs a 2.4 GHz network and time synchronization for certificate validation.

1. Set the board's station MAC in `DEVICE_ID` (uppercase, colon separated). Export a random shared secret in the shell you will use to start the stub and configure the build.

   ```sh
   export PRINTSWARM_DEVICE_SECRET=$(openssl rand -hex 32)
   bench_dir=$(mktemp -d)
   python3 stub/server.py firmware/fixtures/raster.escpos "$bench_dir/job.db" "$DEVICE_ID" &
   stub_pid=$!
   ```

2. Start `cloudflared tunnel --url http://127.0.0.1:18765` in another terminal. Copy its HTTPS URL. Inspect the certificate chain with `openssl s_client -connect HOST:443 -servername HOST -verify_return_error -CAfile /etc/ssl/cert.pem </dev/null`, substituting its hostname for HOST. Obtain the matching trusted root as a PEM file. The successful test used GTS Root R4. [Download the GTS Root R4 PEM](https://pki.goog/repo/certs/gtsr4.pem)
3. Back in the first shell, run `python3 stub/configure_bench.py "$HTTPS_URL" "$ROOT_PEM"` with those variables set to the URL and PEM path. Enter Wi-Fi credentials locally. The generated header and build artifacts contain credentials and are excluded from version control.
4. Run `pio run -d firmware -e freenove-s3-https -t upload --upload-port "$PORT"`. To watch serial logs, use `pio device monitor -p "$PORT" -b 115200`. The board polls every five seconds, downloads the job and sends a delivery acknowledgment after the full transfer.
5. Check the eight bands, END footer and cut. Verify the server state with `sqlite3 "$bench_dir/job.db" 'SELECT state FROM job;'`. A passing protocol trace shows poll 200, download 200, acknowledgment 204, then idle poll 204. Stop the tunnel with Ctrl-C and stop the background stub with `kill "$stub_pid"` in the first shell.

The stub claims the job before sending bytes. A lost acknowledgment or partial transfer cannot make the same database offer it again. A reset mid-delivery leaves the job in `delivering` for inspection. Start with a fresh database only when you intend another physical copy. The HTTPS test build keeps polling its configured endpoint while powered.

## Verified bench result

On November 18, 2026 the ESP32 pulled the job through a temporary public HTTPS tunnel, sent all 73,746 bytes to the Rongta over USB and acknowledged delivery. The operator confirmed paper output. SQLite recorded `delivered`, and subsequent polls returned HTTP 204.

## 5. Set up home Wi-Fi from a phone

1. Start the stub with a fresh job database and a Cloudflare tunnel as in section 4. Set the same device secret, HTTPS URL and trusted root PEM in the build shell.
2. Generate the offline welcome receipt with `uv run --no-project --with qrcode python -B stub/configure_setup.py "$HTTPS_URL" "$ROOT_PEM" "$DEVICE_ID"`. It creates a private setup-network password and pre-renders its Wi-Fi join QR in an ignored build header. The home Wi-Fi credentials come from the phone.
3. Flash with `pio run -d firmware -e freenove-s3-setup -t upload --upload-port "$PORT"`. On a board with no saved Printswarm network, the printer outputs one setup slip. Scan it with the phone camera and accept the prompt to join the printed network.
4. Enter the home network name and password on the setup page. If the page does not open automatically, stay on the printed network and visit `http://192.168.4.1`. The board keeps the setup form available after a failed attempt and saves credentials in NVS after it joins the network.
5. Verify the remote raster receipt and the server's delivered state. Disconnect UART power, reconnect it, and check that the board polls the same queue again using saved Wi-Fi. Keep the stub and tunnel running until that check finishes.

The setup build tries saved Wi-Fi for 30 seconds at boot before offering setup again. The USB printer needs to be attached for the bench firmware to enter setup or start polling.

On November 18, 2026 the phone submitted credentials through this setup flow. The board saved them, closed the hotspot, streamed the 73,746-byte job over USB and acknowledged delivery. After UART power was disconnected and restored, the board logged a power-on reset, reconnected using saved Wi-Fi and received HTTP 204 from the queue. The server recorded exactly one job download.

## 6. Test the direct printer cable and OTA

1. Keep the Rongta on its 24 V brick. Connect its USB-B socket to the Freenove's left OTG socket with the direct C-to-B cable. Connect UART on the right to the Mac. Keep the board powered through the whole update.
2. Start the HTTPS tunnel and prepare the private setup header as in section 5. Build both application images against that same endpoint and secret with `pio run -d firmware -e freenove-s3-ota-baseline -e freenove-s3-ota-update`.
3. Start the stub with a fresh job database and the release 2 image. Run this in the shell containing the exported device secret.

   ```sh
   python3 stub/server.py firmware/fixtures/raster.escpos "$bench_dir/job.db" "$DEVICE_ID" \
     --ota-image firmware/.pio/build/freenove-s3-ota-update/firmware.bin --ota-version 2
   ```

4. Install **release 1** over UART with `pio run -d firmware -e freenove-s3-ota-baseline -t upload --upload-port "$PORT"`. Open the serial monitor. The board enumerates the printer, joins Wi-Fi and checks the authenticated HTTPS endpoint. Release 1 downloads the release 2 application to the other OTA partition, checks the transfer checksum and reboots.
5. Check that serial shows release 2 on the other partition, saved Wi-Fi restored, a current-firmware response and all receipt bytes accepted. Confirm the receipt and cut on paper. Verify that SQLite recorded delivery. Stop the temporary tunnel and stub after verification.

The firmware checks at startup and at one-minute intervals between jobs when it has no pending delivery report. This bench uses HTTPS server validation and an authenticated firmware route. Signed production releases and automatic boot-health rollback are separate from this test.

On November 19, 2026 the direct USB-C to USB-B cable enumerated the Rongta before flashing. With the Mac powering UART, release 1 booted from app0, downloaded the 988,816-byte release 2 image over HTTPS and rebooted into app1. Release 2 reused saved Wi-Fi, received HTTP 304 on the version check, sent all 73,782 bytes of the labeled test receipt over USB, and acknowledged delivery. The operator confirmed the “direct USB cable test” heading on paper. The next queue poll returned HTTP 204.

## Firmware v0.1 acceptance

The repo-root command `uv run scripts/flash.py` installed the v0.1 candidate on the 8 MB Freenove without specifying its MAC or serial port. The board booted release counter 3, opened the provisioning partition, enumerated the Rongta on endpoint 0x01 and rejoined the previously saved Wi-Fi. This run used local-only provisioning. The release counter identifies an OTA build and is separate from a v0.1 release tag.

The physical acceptance sequence is a deliberate BOOT-button reset, setup from the printed slip, a wrong-password retry, a local connection receipt, quiet reconnection after a power cycle and a second full setup on charger power. This walkthrough passed on the Freenove and Rongta kit on November 19, 2026.

On the first physical BOOT-button test, the UART log reported “Home Wi-Fi cleared,” followed by a software reboot and 13,817 setup bytes accepted over USB. The setup network reopened at 192.168.4.1, and the operator confirmed the slip printed.

During the first phone setup, UART recorded one Wi-Fi submission, a successful save and all 115 bytes of the local confirmation receipt accepted by USB. The operator then moved board power from the Mac to a 5 V wall charger and confirmed the expected quiet restart. During the second setup on charger power, the operator deliberately entered a wrong password. The phone returned to the setup form after about 25 seconds. After the correct credentials were entered, the printer produced the local connection receipt.

## Prebuilt installer and workspace verification

From a new local clone, the prebuilt installer verified the checked-in v0.1 bundle with an empty uv cache, without creating a PlatformIO installation or firmware build directory. A changed byte in a test copy of the application failed checksum validation. On the separate compiler path, a fresh PlatformIO toolchain built and packaged a custom bundle and the same installer verified it. The Next.js workspace passed a frozen install, type-check, production build and local smoke checks of the setup page and health route. These checkout checks did not write a physical board.

### Installation on fully erased hardware

On November 20, 2026 we erased the bench Freenove and checked the digest of all 8,388,608 flash bytes against an image filled with `0xff`. From a clean local clone of `e405340`, we ran `uv run scripts/flash.py` with the Rongta powered and attached. The installer selected the board automatically, verified the prebuilt firmware and fresh device provisioning data, and reset the board. The full erase was a bench preparation step. The ordinary install starts with the flash command.

The Rongta printed a setup slip with a Wi-Fi QR code before the operator entered home Wi-Fi credentials. Phone setup produced the local connection receipt. On the subsequent boot, UART reported “Saved Wi-Fi reconnected.”

The operator held BOOT for five seconds and released it. The Rongta printed the setup slip again. The operator retried several incorrect home Wi-Fi passwords, then confirmed the **Connected to Wi-Fi** receipt printed after entering the correct password.

The clean-install walkthrough passed with the Mac supplying USB power through UART. The November 19 run separately verified repeat phone setup on a wall charger.

## Local service authentication

On November 21, 2026, two software printer identities enrolled and polled the production Next.js handlers on this Mac over loopback HTTPS with temporary PostgreSQL storage. Concurrent requests consumed each grant and challenge once. Expired sessions required a fresh challenge. Revocation denied the next poll while the other printer continued. The next hardware check is the ESP32 key and session exchange. [Repeat the test](workflows.md#verify-device-authentication-locally)

## LAN hardware authentication bench

On November 21, 2026, the release-counter-4 candidate compiled for the Freenove profile and passed bundle checks. The installer generated provision images for offline, legacy bearer, and signed enrollment configurations. The Mac resolved its Bonjour name and verified its bench certificate and the Next.js health response on its LAN interface at port 8443. These checks precede the board-side TLS and enrollment check. [Hardware procedure](workflows.md#test-one-esp32-against-a-mac-on-the-lan)

On November 22, 2026, the installer verified the candidate writes on the same 8 MB Freenove. On first boot, the board enumerated the Rongta, rejoined saved Wi-Fi, and reached the Mac’s HTTPS health endpoint by its Bonjour name. UART showed challenge 401, enroll 204, challenge 200, session 200, and poll 204. After a UART-triggered hardware reset, the same board reached its first authenticated poll in 4.1 seconds, with a fresh session and no second enrollment.

The five-minute session expired naturally. At 306.8 seconds after reboot, the poll returned 401. The board signed a fresh challenge and returned to poll 204 at 313.3 seconds. The operator then revoked the temporary registration. The next poll returned 401 at 318.8 seconds, and the next two challenges also returned 401. The bench service was stopped. This run exercised the empty queue and issued no print job.

## Hosted software-printer authentication

On November 23, 2026 the production alias served commit `fbf0b8a`. The Vercel build used `pnpm build && pnpm db:migrate`, and Neon contained the device registration table and Drizzle migration record. The Mac supplied its deployment-protection credential on HTTPS requests. The health check returned 200 and an unsigned poll returned 401.

Two temporary software printers enrolled and polled the empty queue (204). Reusing an enrollment grant or a consumed challenge returned 401. After the five-minute session expired naturally, the old token returned 401 and the same registered key obtained a new session and polled successfully. Revocation denied the first printer’s next poll and challenge while the second printer still received 204. The test removed both temporary registrations. This was a single-deployment software test. The Freenove and Rongta were not used. [Repeat the hosted test](workflows.md#verify-device-authentication-on-a-hosted-deployment)

## Physical ESP32 against protected Vercel through the Mac

On November 23, 2026 (Chicago time), the Freenove and powered Rongta used the direct USB-C–to–USB-B cable, with the Mac on UART. The Mac relayed HTTPS device requests to the production alias serving `fbf0b8a`. Only the relay sent the Vercel protection header. First, two software printers passed enrollment, natural session expiry and revocation through that relay. A separate check using the same grant and key returned 401 when signed for the LAN origin and 204 when signed for the hosted origin.

The installer verified the bench firmware and provisioning writes. The relay observed the board’s first challenge return 401 and its enrollment return 204. The following observations use Mac UTC timestamps on November 24:

| Event | Time (UTC) | Result |
| --- | --- | --- |
| UART reset requested | 04:37:51.043 | Saved Wi-Fi reconnected; the board obtained a fresh session without another enrollment. |
| First authenticated poll after reset | 04:37:58.833 | 204, 7.79 seconds after reset. |
| First poll rejected after natural expiry | 04:43:01.332 | 401. |
| First successful poll after renewal | 04:43:08.492 | 204, 7.16 seconds after the rejected poll. |
| Operator revocation completed | 04:43:09.621 | The next poll at 04:43:14.230 and next challenge at 04:43:19.966 both returned 401. |

Neon showed the same registered public key and an invalidated session after revocation. The Mac closed UART and the relay and removed its temporary grant and TLS files. The board retains the bench candidate and saved Wi-Fi. The test used an empty queue and produced no job receipt. [Repeat the relay test](workflows.md#test-the-hosted-service-through-a-mac-relay)

## Hosted queue to paper

On November 24, 2026, the protected staged Printswarm deployment used Neon for device authentication and Vercel Queues in `iad1` for receipt delivery. The production alias stayed on the prior deployment. The Mac supplied the deployment-protection header and powered the Freenove via UART. The Rongta used the direct USB-C to USB-B cable.

| Check | Observation |
| --- | --- |
| Two software printers | B’s attempt to publish with its device token returned 401. B polled an empty topic and received 404 with zero bytes when requesting A’s actual job ID. A downloaded the exact ESC/POS bytes. B submitted A’s live lease and received 409. A acknowledged it with 204, then polled an empty topic. Both temporary software registrations were removed. |
| One physical receipt | The operator queued marker `78FF01E9` before installing the new board registration. The ESP32 rejoined its saved Wi-Fi, enrolled, opened a session and fetched the receipt at 23:38:29 UTC. Its acknowledgment succeeded at 23:38:30 UTC. The operator confirmed one slip with the matching marker and a cut. |
| Ordinary reboot | UART reset at 23:39:01 UTC. Wi-Fi reconnected, the board opened a new session with the registered key, and its first poll at 23:39:24 UTC returned 204. There was no second download. Revoking the bench registration returned 401 on the next poll and challenge. |

The publisher requested 604,800 seconds of retention. Elapsed seven-day expiry and recovery from a lost acknowledgment were outside this run. [Repeat the hosted receipt bench](workflows.md#print-one-receipt-on-the-desk-board)

## Lost acknowledgment and full-width hosted raster

On November 24, 2026 the same Freenove, Rongta and direct USB cable ran the existing queue firmware with a fresh bench registration and saved Wi-Fi. The Mac powered UART and supplied deployment protection through the relay. All times below are UTC.

| Exercise | Evidence |
| --- | --- |
| Drop the first acknowledgment | The first download of `8D125082` completed at 23:46:37.791. The relay closed the acknowledgment connection before forwarding it at 23:46:38.411. The board kept polling and downloaded the receipt again at 23:48:40.435, 122.6 seconds after the first download. The second acknowledgment returned 204. The operator confirmed two slips with the same marker. |
| Reconnect with the completed job | Opening the UART monitor reset the board after the second acknowledgment. It rejoined Wi-Fi, opened another session and received an empty poll before the raster was submitted. |
| Full-width raster and QR | A private staged copy of the bench publisher combined the repository’s 576-dot eight-band fixture with a rasterized QR, a marked footer and a cut command. The device-facing deployment and firmware stayed the same throughout both prints. A software client compared all 84,748 downloaded bytes with the prepared fixture. On the physical board UART recorded `USB accepted 84748 of 84748 bytes`, followed by HTTP 204 on acknowledgment. The operator confirmed one cut raster with eight bands and footer `END ACE8351C`. A phone decoded the printed QR to the expected example.org URL with fragment `#printswarm-ACE8351C`. The queue returned to empty and the temporary board registration was revoked. |

[Repeat the acknowledgment test](workflows.md#print-one-receipt-on-the-desk-board)

## Direct ESP32 to protected Vercel

On November 24, 2026 the Freenove used home Wi-Fi to connect by TLS directly to a protected staged deployment. The Mac supplied power, serial monitoring and a one-time UART load of the existing Vercel automation bypass into board RAM. The Mac relay was stopped. The bench image allowed only the chosen HTTPS destination, verified its public certificate chain and refused redirects. The bypass alone reached Printswarm and received 401 on a poll without a device session.

The board enrolled and leased receipt `2D9CF41B`. Its first HTTP/1.0 download returned 200 with no transport length. It sent nothing to USB and did not acknowledge. After the fix, on the same registration and queued job, the board downloaded the 55 bytes, reported USB acceptance of all 55 and received 204 on acknowledgment. The next poll was empty. The operator confirmed one matching cut slip.

The board was reset to clear the bypass from RAM and its temporary registration was revoked. The deployed candidate and the local-only v0.1 installer are separate builds. A recipient can use the direct Wi-Fi transport once the service has an entry point for device authentication without the operator’s Vercel credential. [Download-length finding](#hosted-queue-bench)

## Offline receipt expiry on the protected service

On November 24, 2026 (Chicago time), the protected bench publisher queued `799E18ED` with 60 seconds of retention and `666E9CB2` with the normal seven days. Both publications succeeded at 23:59:37 UTC. The Freenove made its first job poll about 77 seconds later, after obtaining the Vercel bypass over UART, enrolling and opening its own device session over Wi-Fi. The Mac powered the board and the relay was off.

The board downloaded one 55-byte receipt, reported USB acceptance of all 55 bytes, acknowledged it, and then polled an empty queue. The operator confirmed exactly one cut slip with the fresh marker `666E9CB2`. This exercises actual queue expiry with a shortened lifetime for one bench message. The seven-day setting was used for the fresh job. [Repeat this test](workflows.md#print-one-receipt-on-the-desk-board)

## Direct test flash across an ESP32 reset

On November 24, 2026 (Chicago time), the Freenove received the shared candidate application and a board-specific provisioning image via `--test-flash`. The dedicated desk-board bypass and the existing operator bypass each reached protected health. A poll carrying only the desk bypass returned 401. Both bypasses remained active in Vercel.

The Freenove enrolled and polled the protected service. A subsequent UART RTS reset at 00:08:47 UTC restarted the board. A passive monitor observed Wi-Fi reconnection, a fresh signed session, a 55-byte receipt download, USB acceptance of all 55 bytes, a 204 acknowledgment, and an empty poll. The operator confirmed receipt `ACB6122E` on paper. The monitor supplied no credentials. The board used the direct printer cable and Mac USB power, with the relay off.

Installer checks verified that the dedicated secret occurred only in the provisioning image for an explicit test flash. Local, regular signed-service and relay configurations omitted it even with the secret set in the checkout. None of the application or boot images contained either bypass. [Reproduce the test flash](workflows.md#flash-the-desk-board-for-protected-vercel-tests)

## Printer power cycle with the ESP32 running

On November 24, 2026 (Chicago time), the Rongta was switched off while the Freenove remained powered by the Mac and its printer cable stayed connected. The board used its stored bench bypass and its own device session against the protected service.

| Stage | Observed outcome |
| --- | --- |
| Original firmware | Receipt `012242D9` was queued during the outage. USB accepted 0 of 55 bytes with the printer off, then 0 again on the two-minute retry after power returned. The device did not acknowledge either attempt. |
| Updated firmware | Only the application image was flashed. With the updated board already connected and authenticated, the operator power-cycled the printer again. UART recorded disconnect at 02:14:31 UTC, then no job polls while the printer was absent. At 02:15:56 UTC the board detected the Rongta again and claimed bulk OUT endpoint `0x01`. There was no ESP32 reset or new session during this second cycle. |
| Delivery | The board retrieved the original pending receipt, USB accepted all 55 bytes, the service acknowledged it at 02:16:00 UTC, and the next poll was empty. The operator confirmed one cut slip matching `012242D9`. |

This test covered power loss between jobs. Paper-out, an open lid, and interruption during an active transfer are separate tests. [Repeat the power-cycle test](workflows.md#power-cycle-the-rongta-while-the-esp32-stays-online)

## Receipt with the Rongta lid open

On November 24, 2026 (Chicago time), the operator opened the Rongta’s paper-roll lid with the paper still loaded and both devices powered. The protected bench publisher queued marker `3739F5AB` after the operator confirmed the lid was open. With the lid still open, the ESP32 downloaded the receipt, USB accepted all 55 bytes at 02:18:43 UTC, and the API acknowledged delivery at 02:18:44 UTC. The operator then closed the lid and confirmed exactly one matching cut slip. The board recorded one download and returned to empty polls without a reset.

The Rongta held this receipt until its lid closed. A successful acknowledgment timestamps USB acceptance. Paper output happened later. This run covered one short receipt with the paper loaded and printer power continuous. [Repeat the lid test](workflows.md#test-a-receipt-with-the-lid-open)

## Receipt with the Rongta out of paper

On November 24, 2026 (Chicago time), the operator removed the whole roll and closed the empty lid. Both the Rongta and the ESP32 stayed powered. The protected bench publisher queued `4B444877` at 02:20:41 UTC. With the roll still out, USB accepted all 55 bytes at 02:20:44 UTC, the API acknowledged the job at 02:20:45 UTC, and the next poll was empty.

After reloading the roll and closing the lid, the operator confirmed exactly one matching cut slip. The trace showed one download and one acknowledgment, with no reset or second submission. This verifies recovery for one short receipt while printer power stays on. [Repeat the paper-out test](workflows.md#test-a-receipt-with-the-roll-removed)

## Power loss during a raster transfer

On November 24, 2026 (Chicago time), the protected publisher queued one 73,790-byte receipt marked `5C71AE42`. A temporary firmware build slowed only the first transfer so the operator could switch off the Rongta after USB accepted the first chunk. The Mac kept the ESP32 powered.

| Attempt | USB and queue result |
| --- | --- |
| Printer switched off mid-transfer | USB accepted 14,336 of 73,790 bytes. The device recorded a disconnect and withheld acknowledgment. |
| Printer switched back on | The same running ESP32 reclaimed the printer. After the two-minute lease expired, it downloaded the original receipt again and sent all 73,790 bytes from the beginning at normal speed. The API accepted the only acknowledgment at 02:26:24 UTC and the next poll was empty. |

The operator confirmed all eight bands, the footer `END 5C71AE42` and the final cut on the recovered copy. After restoring the previous application image, the board rejoined saved Wi-Fi, opened a fresh device session through the protected endpoint and polled an empty queue. [Repeat the mid-transfer test](workflows.md#interrupt-a-raster-while-usb-is-sending-it)

## Virtual and physical receipt comparison

On November 24, 2026 (Chicago time), localhost and protected Vercel previews accepted the original 84,748-byte QR fixture with SHA-256 `56eea214140b6fab486087dfecf874192cc3e4a8b0a95dabccbb7cfdcd212c1e`. The PNG matched all 576 × 1,024 dots in the eight bands. An independent reader decoded the QR to `https://example.org/#printswarm-ACE8351C`. Chrome exercised Start printer, Print eight bands, paper display and pause on local and preview.

| Physical reference | Firmware image SHA-256 and observation |
| --- | --- |
| Direct USB confirmation for this comparison | Desk image `8c6ff6a6012acfb4d78f686b6597f3406738b5cf3a59dc70c2af76a4c591e13a`. On November 25 UTC, download returned 200 at 03:03:05. USB accepted 84,748 of 84,748 at 03:03:06, acknowledgment returned 204 at 03:03:07 and the next poll was empty. The operator confirmed the eight bands, matching QR, footer and cut. The board kept its provisioned origin and firmware. Opening the UART monitor rebooted the board before the test. |
| Earlier marked raster and dropped acknowledgment | Queue candidate `c6f6216dc27c3e8ed3b48b1e260a8bf0adec56968a9a21cce28e29eb4fa8587f`. The Mac relay supplied deployment protection for these earlier tests. |
| Earlier mid-transfer power loss | Paced first-attempt image `6ec943622a97a4115099d696993b0fe157264e070b77963006f87b540fbd9d49`. The observed 14,336-byte prefix is the simulator’s injected disconnect point. The invariant is withholding acknowledgment after a partial transfer and restarting from byte zero. |

Local and preview fault runs exercised both sides of a lost acknowledgment, retry after a partial transfer, actual expiry and recovery of buffered short slips. Two protected builds on one Neon preview database enrolled distinct keys using the same device UUID. Each printed from its own queue. The other deployment's bearer returned 401, a cross-queue download returned 404 with zero bytes, a foreign lease acknowledgment returned 409 and the intended acknowledgment succeeded. [Repeat the virtual checks](virtual-printers.md#run-the-end-to-end-checks)

## Physical printer claim

On November 28, 2026, the Freenove ESP32-S3 detected the Rongta, rejoined saved Wi-Fi, enrolled on the protected full-mode preview and completed an authenticated poll. The application image had SHA-256 `5d0c2f76d0aecafa1974b74b3232cc48e31852198e116135a829c9c17419c12c`.

The operator then reported completing the BOOT Wi-Fi reset, phone setup and claim from the printed QR. A database check for that board found exactly one member in its current ownership period. The member matched both the account that redeemed the slip and the recorded owner, and that account had a passkey. The UART recording covers initial enrollment and polling. [Household test procedure](workflows.md#claim-a-printer-and-sign-back-in)

The operator confirmed that signing in to the same protected preview on a Mac with the existing passkey opened the same account and showed the physical printer under **Account**.

## Unattended test plan

Start a **seven-day powered soak** once the connected service exists. This is a proposed first test, not a lifespan rating. Use the desk location and intended 5 V charger, with the printer on its own 24 V supply. Record firmware version, last successful poll, reset reason, minimum free heap and largest free block. Keep frequent samples in RAM or on the server. Print one marked job daily and compare the physical output to its job history. Repeat after fixing any observed recovery failures.

| Exercise | Current reason to test it | Passing outcome |
| --- | --- | --- |
| Cut power, then restore printer, router and ESP32 in different orders | Saved Wi-Fi currently gets a 30-second boot attempt. Failure opens the setup portal, which waits for a new submission. | The board keeps its Wi-Fi settings, rejoins when the router returns and resumes polling without a person or duplicate setup slips. |
| Turn the printer off and on while the bridge stays powered. Also open the lid and run out of paper. | Printer power-cycle recovery passed on the Freenove and Rongta. The board reclaimed the USB interface and printed a pending receipt without rebooting. With the lid open and paper loaded, USB accepted a short receipt and the Rongta printed one copy after closure. With the roll removed and the lid closed, the Rongta accepted a short receipt and printed it once after reload. Power loss during a raster left the first 14,336 bytes unacknowledged. After reconnection and lease expiry, the board sent all 73,790 bytes from the start and the operator confirmed paper output. | Detect loss or a stalled transfer, release resources, rediscover the printer and distinguish waiting, delivered and uncertain jobs. Print one new job after recovery. |
| Interrupt DNS, time sync and hosted HTTPS. Exercise device-token renewal and CA rotation. | The current code waits indefinitely for a plausible clock before HTTPS and provisions a trust root with the board. Five-second polling and roughly minute-level OTA checks are bench settings. | Bounded waits, retry backoff with jitter, automatic recovery and a tested trust-root rotation path. Verify that a service outage leaves home Wi-Fi and household ownership intact. |
| Interrupt power during transfer, acknowledgment and an OTA download. Test an image that boots but fails its health check on a recoverable bench board. | The bench established a successful alternate-slot update. Application health rollback and ambiguous print recovery are separate behaviors. | A bootable image recovers, persistent credentials survive, and an unacknowledged job can be redelivered within its retention window, even if paper already printed. Verify automatic fallback for a bad release before relying on remote-only updates. [Espressif OTA and rollback](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/system/ota.html) |
| Observe long-running memory use and flash writes | The normal poll path streams bytes in RAM. Provisioning, changing Wi-Fi and installing OTA images write flash. Flash endurance varies by part and by how often sectors are erased. | Heap remains bounded across repeated TLS connections, idle polls cause no application flash writes, and reset history is explainable. Inspect the exact flash part before estimating endurance. [Espressif NVS endurance FAQ](https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/storage/nvs.html) |

At a five-second interval, one idle device would make up to about 17,280 job polls per day before accounting for request time and other work. Measure service traffic separately from flash wear. Inspect charger stability and enclosure temperature at the installed location. Monitor paper supply, cutter jams and print quality as separate printer maintenance items. The exact printer model and its head/cutter ratings still need confirmation from the unit label and matching manual.

## Friction log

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

### Hosted auth bench

Vercel Authentication on all URLs redirects unauthenticated device requests before the Next.js handlers run. The Mac’s hosted verification command sends the automation bypass as a header only to the configured HTTPS origin and refuses redirects. With that header, the production health check returned 200 and Printswarm independently denied the unsigned poll with 401. The ESP32 firmware currently sends its own device credentials and has no deployment-protection credential.

The signed proof includes the canonical service origin. Pointing a signer at the LAN URL alone produced 401. The bench installer now provisions the hosted signing origin and a separate HTTPS transport origin. The software client and Freenove both authenticated through the relay with the bypass on the Mac. Opening UART on this board can trigger a reset; the explicit reset in the bench notes was timed from the monitor’s reset request.

### Hosted queue bench

The Mac resolved its Bonjour hostname to both loopback and its LAN address. Taking the first IPv4 result prevented the relay from starting. The relay now selects a resolved address assigned to a non-loopback interface.

The Vercel CLI supplied a development-scoped OIDC token even when `vercel env run` loaded production variables. The protected staged function published the fixed bench receipt using its own runtime identity. The operator key stays off the ESP32. Poll peeks with zero visibility timeout so only the download starts the two-minute lease. [Vercel Queues API](https://vercel.com/docs/queues/api)

For the lost-acknowledgment test the relay must drop the request before forwarding it. Dropping only the HTTP response would allow the queue to record success. Use `--drop-first-ack` for one matching delivery. Start the UART monitor before publishing a job if you need its USB byte count. Opening the monitor reset this Freenove during the bench.

The Mac relay set HTTP `Content-Length` on every download. Vercel served the same receipt to an HTTP/1.0 client with a close-delimited body and no length header. The ESP32 reported a successful download with size `-1` and left the job unacknowledged. The service now includes the ESC/POS byte count in `X-Printswarm-Bytes`. The firmware checks that count against HTTP length when both are present, accepts raw unencoded receipt bytes, and acknowledges only after USB accepts the declared length.

The first direct hardware run loaded the Vercel bypass into RAM over UART. A reboot then needed operator input before a test could resume. The explicit test flash now provisions a separate revocable desk-board secret and the target HTTPS origin. Reboots keep using the board’s own signing key and the stored test bypass.

### Rongta power loss

With the Freenove still on Mac power, the Rongta power switch dropped its USB connection. The original board firmware kept polling the queue with the old printer handle. Both the download during the outage and the retry after printer power returned delivered 0 of 55 bytes to USB. Neither attempt was acknowledged. The signed-device polling loop now services USB attach/detach events before polling or taking a lease, releases the disconnected interface and claims the printer again when it returns.

With the Rongta lid open and paper loaded, the API acknowledged the receipt before it appeared on paper. The operator saw exactly one cut slip on closing the lid. Use USB acceptance for the delivery timestamp and a physical observation for the print result. [Lid-open bench](docs/bench.md#receipt-with-the-rongta-lid-open)

The Rongta also accepted a short job with the whole roll removed and the lid closed. The queue was already empty before reload. Reloading produced one marked slip without resubmitting. [Paper-out bench](docs/bench.md#receipt-with-the-rongta-out-of-paper)

At normal speed USB accepted the entire 73,790-byte raster in under one second on retry. To interrupt a known partial transfer by hand, the bench build paced only the first attempt and logged its first successful chunk. A retry starts the receipt from the beginning, so a user may also find paper from the interrupted attempt. [Mid-transfer bench](docs/bench.md#power-loss-during-a-raster-transfer)

### Virtual printer qualification

The original hosted QR is a different payload from the repository’s eight-band raster. Its exact bytes were recovered from the staged bench publisher. The physical board’s provisioned transport host points at a specific deployment, so printing a known fixture there checks paper fidelity while a new preview exercises the candidate service. Record both targets. Build-time migrations also need deployment-specific registration tables when two builds share the same preview database. Queue isolation alone leaves bearer sessions in a shared table. [Comparison](docs/bench.md#virtual-and-physical-receipt-comparison)
