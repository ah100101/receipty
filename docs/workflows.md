# Printswarm workflows

Run commands from the repository root. Use the commit containing this guide or later on main. The v0.1 firmware tag predates the prebuilt installer. The release bundle contains the shared binaries retained from the tested v0.1 install. No per-device provisioning image is shipped.

## Repository layout

```text
apps/web/app/             Next.js App Router UI and API routes
firmware/src/             ESP32 application source
firmware/releases/v0.1/   bootloader, partition table, OTA selection, app and SHA-256 manifest
scripts/flash.py          verify, provision and install a bundle
scripts/build_firmware.py compile and package a new bundle
stub/                     single-job service and offline setup-slip generator
docs/                     operating instructions and bench evidence
```

Device auth handlers live under `apps/web/app/api/device/`. The current prebuilt firmware still uses the bench bearer protocol. Its Wi-Fi onboarding can run independently of the new service.

## Dependencies by role

| Role | Install on the workstation | Resolved by the repo |
| --- | --- | --- |
| Firmware user | Git, uv, USB serial access | uv supplies a compatible Python (3.10–3.13), esptool 5.6.0, Espressif NVS generator 0.3.0, and qrcode 8.2. |
| Web contributor | Git, Node 24 and pnpm 10.28.2 | The pnpm lockfile pins Next.js, React, React DOM, TypeScript and type packages. |
| Firmware contributor | Same as firmware user | The build script installs PlatformIO 6.1.18 and pip 25.3 for its toolchain bootstrap. The firmware project selects Espressif32 6.12.0 and its framework and compiler packages. |
| Remote bench operator | Firmware-user tools plus Python 3 for the stub, a reachable HTTPS endpoint and its trusted root | The bench service uses Python's standard library and SQLite. A temporary Cloudflare tunnel worked on the bench. |

## Install or reinstall a prebuilt release

1. Clone the repository from its Git remote, enter `printswarm`, and run `uv run scripts/flash.py --verify-only`. This checks SHA-256, required images, partition layout and flash bounds without touching USB. For a local clone, use `git clone /path/to/printswarm printswarm-clean` and enter that directory.
2. Back up anything you want to keep on the board before installation. Connect the supported 8 MB ESP32-S3 by UART. Run `uv run scripts/flash.py`. If several serial devices are available, use `uv run scripts/flash.py --port PORT` with the board's port, such as `COM4` or `/dev/cu.usbmodem…`. Provisioning uses the actual board MAC.
3. Connect the powered receipt printer to OTG and power the board. Follow the printed slip. Check that the setup page accepts Wi-Fi and the local confirmation receipt prints. A connected print service is optional.
4. For an ordinary reinstall, use the same flash command. It regenerates the setup-slip password. On the Printswarm layout the home Wi-Fi survives. To repeat onboarding, hold BOOT on the running board for five seconds and release.
5. For a service-enabled install, set `PRINTSWARM_DEVICE_SECRET` to the device's registered secret in your shell, then run `uv run scripts/flash.py --service-url "$HTTPS_URL" --ca-pem "$ROOT_PEM"`. To reproduce the stub test, use the [bench service instructions](bench.md#4-pull-one-receipt-over-https) for service startup and tunnel setup, then use this prebuilt flash command in place of the historical build steps. Confirm a job is delivered once and the next poll is idle.

A developer who already uses the pnpm workspace can run `pnpm flash` with the same arguments. Firmware users can skip the web dependencies entirely.

## Validate a truly fresh board

Use a blank spare if available. For a deliberately destructive test on a backed-up bench board, identify its UART port and MAC with `uvx --from esptool==5.6.0 esptool --chip esp32s3 --port PORT flash-id`. After confirming the physical target, run `uvx --from esptool==5.6.0 esptool --chip esp32s3 --port PORT erase-flash`. A full erase removes the current firmware, Wi-Fi settings and provisioning.

From a fresh clone, install the prebuilt firmware with `uv run scripts/flash.py --port PORT`. A passing run produces the QR slip on the first boot with the printer attached. Enter a wrong home Wi-Fi password once, wait about 25 seconds, then enter the right password and check the confirmation receipt. Power-cycle for quiet reconnection, then reset with BOOT and repeat setup. Mac USB power is fine for this walkthrough. Record the actual board, printer, power source and outcome in the bench notes.

## Develop the web app

Use [the virtual printer workflow](virtual-printer-plan.md) to print from a local app and inspect the resulting paper.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Run `vercel login` and `vercel link` once first. `pnpm dev` then does three things:

1. `vercel env pull` writes the project's Development values into the gitignored root `.env.local`. This also renews the 12-hour Vercel OIDC token that AI Gateway and Blob use.
2. `pnpm db:migrate` brings the development database, the Neon `development` branch, up to date. Previews and production migrate in their builds.
3. `pnpm dev:all` runs `vercel dev --local --listen 3417`. It starts the web app and the Eve agent as `vercel.ts` describes them and routes `/eve/v1/*` to Eve. `vercel dev` refuses to start when the `dev` script itself calls it, so that call lives in `dev:all`.

The port is fixed because Development's `PRINTSWARM_SERVICE_ORIGIN` is `http://localhost:3417`, and passkeys, device signatures and printed links bind to it.

`.env.local` holds Development values only. Preview and production values live only in the Vercel project. `pnpm dev`, `pnpm build` and `pnpm db:migrate` read `.env.local`, so another environment's values there would reach its database. Hosted commands take their values from the shell instead: see [Hosted operator values](#hosted-operator-values).

Open http://localhost:3417 for the full-mode welcome, http://localhost:3417/setup for the hardware setup page and http://localhost:3417/dev/printers for virtual printers. Run `curl -fsS http://localhost:3417/api/health` to check the web service.

## Claim a printer and sign back in

1. Run `pnpm dev` from the repository root.
2. Open http://localhost:3417/dev/printers, start a virtual printer and choose **Print claim slip**. Under the slip, choose **Open the link on this slip**. Scanning a localhost URL on a separate phone would address the phone itself. For a phone, use the hosted deployment.
3. Enter a display name and choose **Create passkey and claim**. Name the printer, open Account, sign out, and return from the homepage. One enrolled printer can have only one successful first claim per ownership period. An already signed-in person can use the same flow to claim another printer.
4. Run `pnpm verify:household` for a disposable Postgres/browser check. The test enrolls software printers, reads the QR from ESC/POS, exercises independent credentials racing for a slip, and checks session revocation, interrupted claims and adding a spare passkey. Set `PRINTSWARM_BROWSER_CHANNEL=chrome` for installed Google Chrome, or install Playwright Chromium.
5. For a live deployment, set a random secret of at least 32 characters in `BETTER_AUTH_SECRET`, the deployment mode, and the canonical HTTPS `PRINTSWARM_SERVICE_ORIGIN`. Passkeys bind to that origin. A preview uses its branch URL as its origin instead, and every build migrates its own environment's database. The Vercel project's root directory is the repository root, because `vercel.ts` deploys two services. Full mode also needs the settings in [Chat with Eve](#chat-with-eve).

For a two-person test on one Mac, run `pnpm verify:household`. Two isolated browser profiles use separate passkeys. The test reads the QR from the printer bytes, joins, leaves, checks that the owner keeps access, and rejoins with a fresh slip.

To hand a printer to a new household, hold its button for 30 seconds while the board is online. The current household loses the printer and everything that came with it, and a new claim slip prints. On a virtual printer, open **Printer conditions** and choose **Hold the button 30 seconds**. The 30-second hold is in the `printswarm-s3` firmware source. The checked-in v0.1 images predate it.

A signed-in member can choose **Print invitation** from the printer console. Each slip admits one person within 30 minutes. **Leave printer** ends that person’s access and invalidates their outstanding invitations. The account and its passkeys remain available.

The claim lives for 30 minutes. A replacement invalidates the earlier slip. The source firmware requests the first household slip after the installer clears Wi-Fi and the enrolled board reconnects. The shipped v0.1 binary still uses the bench protocol. The physical action for requesting a replacement depends on the final enclosure.

## Chat with Eve

Eve is the built-in agent. In full mode each member has a private chat with each of their printers at `/printers/PRINTER_ID`, and the printer console links to it.

1. Run `pnpm dev` and claim a virtual printer as above. Eve reaches AI Gateway with the Vercel OIDC token that `pnpm dev` pulls.
3. Open the chat and ask for a slip. The page shows the slip and counts down five seconds. **Stop** keeps it off the paper.
4. Ask Eve to send a slip to a group, or to add tasks to a list. A slip for other people waits on a card until you press **Print to N printers**.

Locally Eve's memory lives in the agent process and is gone when it stops. A deployment keeps it in a private Vercel Blob store. Create and connect that store once with `pnpm exec eve integration setup file-memory`.

Three settings shape Eve on a deployment:

| Setting | What it does |
| --- | --- |
| `PRINTSWARM_MODE=full` | Turns the chat on. Service mode has no chat. |
| `PRINTSWARM_MONTHLY_AI_ALLOWANCE_USD` | Each printer's monthly AI allowance in dollars. Required in full mode. When a printer has used it, the chat prints the person's own words until the first of the next month, UTC. |
| `PRINTSWARM_AGENT_MODEL` | An AI Gateway model ID. Defaults to `anthropic/claude-sonnet-5.5`. |
| `BLOB_STORE_ID` | The private Vercel Blob store for photos. Each environment keeps its photos in its own folder. Locally, pull it with `vercel env pull` along with `VERCEL_OIDC_TOKEN`. |

## Print from a script

1. Sign in, open the printer console and choose **Connect an agent or a script**. Under **Your scripts**, name a token and create it. Copy the token then, because it is shown once. Save it as `PRINTSWARM_TOKEN` in your shell.
2. Send a document. The token decides which printer it prints on.

   ```sh
   curl -X POST "$PRINTSWARM_ORIGIN/api/v1/print-jobs" \
     -H "Authorization: Bearer $PRINTSWARM_TOKEN" \
     -H "Idempotency-Key: $(uuidgen)" \
     -H "Content-Type: application/json" \
     -d '{"version":1,"theme":"message","elements":[{"type":"heading","text":"Hello"},{"type":"text","text":"Printed from a script."}]}'
   ```

   The response is the job: `id`, `state`, `createdAt`, `expiresAt` and `usbAcceptedAt`. A new job returns `201`. Sending the same `Idempotency-Key` and document again returns `200` with the first job, so a retry never prints twice. The same key with a different document returns `409`.
3. Read the job with `curl "$PRINTSWARM_ORIGIN/api/v1/print-jobs/$JOB_ID" -H "Authorization: Bearer $PRINTSWARM_TOKEN"`. `state` moves from `pending` to `sending` to `usb_accepted`. A job the printer never collects reads `expired` after seven days. `usb_accepted` means the printer took the bytes. Paper can still come out later, and a lost acknowledgment can print a slip twice.
4. To see a slip without printing it, post the same body to `/api/v1/print-previews`. It returns a PNG and stores nothing.

The document format is published as JSON Schema at `/api/v1/print-document-schema`. Elements are `heading`, `text`, `caption`, `tag`, `qr` and `divider`, plus `row` and `stack` to group them. Errors use `application/problem+json`. An invalid document returns `422` with one entry per bad field. The slip font covers Latin and Cyrillic text, and a document with other characters, such as emoji, is refused with the characters named.

A deployment behind Vercel Deployment Protection also needs `-H "x-vercel-protection-bypass: $VERCEL_AUTOMATION_BYPASS_SECRET"` on each request. Revoke a token on the same page. It also stops working when you leave the printer.

## Print from your own agent

Any agent that speaks MCP over HTTP can print: Claude, Claude Code, ChatGPT and others.

1. Sign in, open the printer console and choose **Connect an agent or a script**. Copy the address under **Your agent**. It is the service origin followed by `/mcp`.
2. Add that address to the agent as an MCP server. In Claude Code:

   ```sh
   claude mcp add --transport http printswarm "$PRINTSWARM_ORIGIN/mcp"
   ```

3. The agent opens a browser. Sign in with your passkey, choose a printer and choose **Allow access**.
4. Ask the agent to print something. It has three tools: `preview_document` returns the slip as an image, `print_document` prints it and `get_print_job` reads a job's state.
5. To stop it, choose **Disconnect** on the same page. Its next call is refused. Connecting again asks which printer again.

An agent identifies itself with a Client ID Metadata Document, which is how Claude, Claude Code and ChatGPT sign in today. Dynamic Client Registration is off. The endpoint answers MCP revision 2026-07-28 and, without sessions, clients that still speak a 2025 revision.

An agent cannot log in to Vercel, so Deployment Protection has to be off for the address it uses. Against a protected preview, an agent that sends custom headers can carry the bypass header instead.

## Test a pull request on its preview

Every preview shares one database, separate from production's. Set these once for the Preview environment in Vercel: `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for the preview database, `BETTER_AUTH_SECRET`, `PRINTSWARM_MODE=full`, `PRINTSWARM_VIRTUAL_PRINTERS=1`, `BLOB_STORE_ID` (the private Blob store's ID) and `VERCEL_FORCE_NO_BUILD_CACHE=1`. The project also needs a Protection Bypass for Automation secret, which Vercel hands to each deployment.

1. Open the pull request's branch URL, which looks like `https://printswarm-git-BRANCH-TEAM.vercel.app`, and log in to Vercel. Passkeys bind to this address. The per-deployment address will not work for sign-in.
2. Open `/dev/printers`, start a virtual printer and choose **Print claim slip**. Open the QR link from its paper and claim the printer with a new passkey.
3. Create a token on the **Connect** page and use the commands in [Print from a script](#print-from-a-script), adding the bypass header. The virtual printer shows the slip.

Each branch has its own address, so each branch needs a fresh virtual printer and passkey. If two open branches carry different migrations, the second preview can end up with the wrong tables. Reset the preview database from its parent in Neon, then redeploy.

## Verify device authentication locally

From the repo root with Node 24, pnpm and an OpenSSL CLI supporting `req -addext`, run:

```sh
pnpm install --frozen-lockfile
pnpm verify:device-auth
```

The command builds Next.js and runs two software printer identities against the production handlers over HTTPS on loopback. It starts a temporary PostgreSQL cluster, trusts a temporary certificate inside the test client, and removes the database and certificate when the run finishes. The test issues and revokes grants through the operator CLI using credentials for that temporary database. A passing run prints four PASS lines. The expiry checks advance the stored deadlines in the test database.

## Hosted operator values

Commands that act on a hosted deployment read its values from the shell, never from a file. `.env.local` holds development values, and a hosted command must fail rather than reach the development database. Enter the values for one terminal session. `read -rs` keeps each one off the screen and out of shell history:

```sh
for name in PRINTSWARM_SERVICE_ORIGIN DATABASE_URL DATABASE_URL_UNPOOLED VERCEL_AUTOMATION_BYPASS_SECRET; do
  printf '%s: ' "$name"; read -rs value; export "$name=$value"; echo
done; unset value
```

- `PRINTSWARM_SERVICE_ORIGIN`: the deployment's canonical HTTPS origin.
- `DATABASE_URL` and `DATABASE_URL_UNPOOLED`: the pooled and direct connection strings for that environment's branch, from the Neon console. Vercel stores them as sensitive and cannot show them.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: the project's Protection Bypass for Automation, under Deployment Protection in the Vercel project settings.

Close the terminal when you finish.

## Verify device authentication on a hosted deployment

From the repo root, run `pnpm verify:device-auth:hosted` after deploying the migrations, with the [hosted operator values](#hosted-operator-values) set. All hosted tests run with Vercel Deployment Protection enabled. Set `VERCEL_AUTOMATION_BYPASS_SECRET` on the process that connects to Vercel. This includes health checks and requests that deliberately omit Printswarm device credentials to check for HTTP 401. The Mac sends the bypass header to that origin and refuses redirects.

The test creates two temporary registrations through the operator CLI, enrolls both software printers, checks grant and challenge reuse, and waits five minutes for natural session expiry. It renews sessions, revokes one device while the other still polls, and removes the registrations it created. A passing run prints three PASS lines and a cleanup count. This exercises the empty-queue API and requires no hardware.

## Test one ESP32 against a Mac on the LAN

This maintainer walkthrough uses a local candidate bundle. The shipped v0.1 image uses the earlier bearer protocol.

1. From the repo root run `uv run scripts/build_firmware.py --output dist/lan-auth-candidate` once and verify it with `uv run scripts/flash.py --bundle dist/lan-auth-candidate --verify-only`.
2. Run `pnpm bench:device` on the Mac. It resolves the Mac’s Bonjour name, binds HTTPS to its LAN IPv4 address on port 8443, verifies the health route, and prints the service origin and public CA path. Keep that terminal open. PostgreSQL listens on loopback. Stopping the bench removes its temporary registrations and certificates.
3. Connect the powered printer to the left OTG port and the Mac to the right UART port. Type `grant` in the bench terminal immediately before installing. It prints a private file path for a ten-minute grant. In another terminal run the command below using the three values from this bench session.

   ```sh
   uv run scripts/flash.py --bundle dist/lan-auth-candidate \
     --service-url "$BENCH_ORIGIN" --ca-pem "$BENCH_CA" --enrollment-file "$GRANT_FILE"
   ```

4. Verify the bench logs show health 200, enrollment 204, session 200 and poll 204. An initial challenge 401 is expected for a new registration. Reboot and verify another session and poll with the existing identity. After the five-minute session expires, observe a fresh challenge, session and successful poll.
5. Type `revoke DEVICE_ID` in the bench terminal. Verify the next poll returns 401 and subsequent challenge requests are denied. Record observed results before typing `stop`. The device generates its signing key on first use and keeps it in provisioning flash. BOOT Wi-Fi reset preserves the key. A new installer run replaces provisioning and needs a new grant.

## Test the hosted service through a Mac relay

1. Set the hosted verification variables from the previous section. Run `pnpm bench:hosted-relay` on the Mac and keep it running. It binds HTTPS on the Mac’s LAN address and prints its Bonjour URL and a temporary public CA file. Each run creates a new CA. The relay forwards the health check and the device routes for authentication and delivery to the configured origin, adds the deployment-protection header on the Mac, and logs timestamps, paths and HTTP statuses.
2. In a second terminal, set `PRINTSWARM_BENCH_RELAY_URL` to the printed URL and `NODE_EXTRA_CA_CERTS` to the printed CA file. Run `pnpm verify:device-auth:hosted`. The software printers connect to the Mac, sign the hosted origin, and complete the five-minute expiry and revocation checks against the hosted database.
3. Build a candidate with `uv run scripts/build_firmware.py --output dist/hosted-relay-candidate` (use a fresh output directory for each build). For the physical bench, save a fresh ten-minute grant in the relay’s private temporary directory. From the repo root run:

   ```sh
   GRANT_FILE="$(dirname "$NODE_EXTRA_CA_CERTS")/board-grant.json"
   (umask 077; cd apps/web && node scripts/device-admin.ts grant > "$GRANT_FILE")
   ```

   With the Rongta powered and its USB cable on OTG, run the installer using the canonical hosted origin for `HOSTED_ORIGIN`:

   ```sh
   uv run scripts/flash.py --bundle dist/hosted-relay-candidate \
     --service-url "$HOSTED_ORIGIN" --bench-relay-url "$PRINTSWARM_BENCH_RELAY_URL" \
     --ca-pem "$NODE_EXTRA_CA_CERTS" --enrollment-file "$GRANT_FILE"
   ```

4. Observe one enrollment and a successful poll, reset the board, and confirm a fresh session without re-enrollment. Leave it running past five minutes, verify renewal, then revoke its bench registration and confirm the next poll and challenge fail. From the repo root, revoke the device ID from the grant file:

   ```sh
   DEVICE_ID="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).deviceId' "$GRANT_FILE")"
   (cd apps/web && node scripts/device-admin.ts revoke "$DEVICE_ID")
   ```

   Stop the relay with Ctrl-C to close the port and remove its TLS files. A future relay run requires reprovisioning the board with the new CA.

## Flash the desk board for protected Vercel tests

Create a dedicated **Protection Bypass for Automation** in the Printswarm Vercel project. Give it a recognizable name so it can be revoked independently. Enter it as `PRINTSWARM_BENCH_BYPASS_SECRET` in the shell you flash from, the same way as the [hosted operator values](#hosted-operator-values). Do not save it in a file. The project’s main bypass continues to serve the Mac tooling.

Use a candidate bundle built with `uv run scripts/build_firmware.py --output dist/test-flash-candidate`, a fresh signed enrollment file, and a trusted CA for the deployment. `TEST_ORIGIN` is the exact protected HTTPS deployment the board will contact. `HOSTED_ORIGIN` is the canonical service origin used to verify its signature. If they match, omit `--service-url`.

```sh
uv run scripts/flash.py --test-flash "$TEST_ORIGIN" \
  --bundle dist/test-flash-candidate --enrollment-file "$GRANT_FILE" \
  --service-url "$HOSTED_ORIGIN" --ca-pem "$SERVICE_CA_PEM"
```

After boot or power loss the board reads its desk bypass from the provisioning partition and sends it over TLS to the selected deployment on each device request. It authenticates as a printer with its own key. The Mac can supply USB power. For a production install, omit `--test-flash`: the installer rewrites the provisioning partition without the test secret, even when the variable exists on the flashing computer. Revoke the dedicated Vercel secret before releasing the board from the bench. [Vercel automation bypass settings](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

## Print one receipt on the desk board

1. Flash the desk board for the hosted origin using the previous section, then claim it from its paper slip.
2. Create a script token for it and print a note with the commands in [Print from a script](#print-from-a-script). Put a unique word in the note.
3. Match the word to the cut slip, then reset the board. Confirm a new session and an empty poll after reboot, and that the job reads `usb_accepted`.

To test a lost acknowledgment, start the relay with `cd apps/web && node scripts/bench-hosted-relay.mjs --drop-first-ack`. Print one note for the board. The relay closes the connection on the first acknowledgment matching the downloaded lease, before sending it upstream. Keep the board powered. After the two-minute lease, look for a second download, the same note on both cut slips, a successful acknowledgment, and then an empty poll.

## Power-cycle the Rongta while the ESP32 stays online

1. Use the protected desk-board setup. Open the UART monitor before the test and wait for a claimed USB printer interface and an empty authenticated poll. Opening UART on the Freenove can reset it.
2. Switch off only the Rongta’s own power supply. Leave the printer USB cable connected to the ESP32 and keep the ESP32 powered from the Mac. Wait for the disconnect event.
3. Print one note with a unique word, using [Print from a script](#print-from-a-script).
4. Restore printer power. Without touching the ESP32 or reopening UART, check for a new USB printer interface, one cut slip with that word, full USB byte acceptance, a successful acknowledgment and an empty poll. Check the UART trace for any intervening board reset.

## Test a receipt with the lid open

1. Begin with an empty authenticated poll, paper loaded, and both devices powered. Open the paper-roll lid and leave the roll in place.
2. Print one note with a unique word, using [Print from a script](#print-from-a-script). Keep the lid open while recording the job’s download, USB acceptance and acknowledgment.
3. Close the lid with the paper end sticking out. Compare the cut slip with the submitted note and check for one copy, one download and an empty poll. Record physical output separately from the API acknowledgment.

## Test a receipt with the roll removed

1. Start with both devices powered, the UART monitor running and an empty authenticated poll. Remove the whole paper roll and close the empty lid.
2. Print one note with a unique word, as in the lid test. Keep the roll out while recording whether USB accepts the transfer and whether the API receives an acknowledgment.
3. Replace the roll in its original orientation with paper extending past the cutter. Close the lid and check the note and the number of cut slips. Compare the paper result with the UART trace for downloads, acknowledgments, retries and resets.

## Interrupt a raster while USB is sending it

1. Save the running application bundle and verify it with `scripts/flash.py --bundle BUNDLE --verify-only` through `uv run`. In a temporary bench build, add an 850 ms delay after each successful 1,024-byte USB transfer on the first receipt larger than 65,536 bytes. Log the first successful chunk. Keep the transfer result, reconnect and acknowledgment paths as shipped. Flash only the bench application to the board’s verified active app slot and attach UART before queuing.
2. Print a document of about 40 lines of text with [Print from a script](#print-from-a-script), so the receipt is larger than 65,536 bytes. Start it with a unique heading and end it with a matching END line. Wait for the first confirmed USB chunk, then switch off only the printer. Check the USB total is greater than zero and less than the receipt length, and that the board withholds acknowledgment.
3. Restore printer power and keep the ESP32 running. Allow the original lease to expire. Confirm the original job downloads again, USB accepts every byte, and the API acknowledges it once followed by an empty poll. Inspect the text, matching END line and final cut. A partial first strip may remain.
4. Restore the saved application image, preserving provisioning, and verify the board reauthenticates and gets an empty poll.

## Customize firmware or prepare a release

| Scenario | Command or procedure |
| --- | --- |
| Build your modified source | `uv run scripts/build_firmware.py --output dist/my-firmware` |
| Validate a custom build | `uv run scripts/flash.py --bundle dist/my-firmware --verify-only` |
| Install the custom build | `uv run scripts/flash.py --bundle dist/my-firmware --port PORT`. Add service arguments for a connected device. |
| Prepare the next maintainer release | Bump the integer OTA release in `env:printswarm-s3`, then build once into a **new** directory, e.g. `uv run scripts/build_firmware.py --output firmware/releases/v0.2`. Validate and physically test those files with `--bundle`. Advance the default bundle path in `scripts/firmware_bundle.py`, commit the files and record the test evidence before tagging. |
| Test OTA | Use the candidate bundle's `firmware.bin` with the stub's `--ota-image` and matching `--ota-version`. Test on a service-provisioned board running an earlier compatible release. Confirm the new partition boots and prints. [OTA bench procedure](bench.md#6-test-the-direct-printer-cable-and-ota) |

Keep custom build output in ignored `dist/`. The packaging command requires a new output directory so an accidental rebuild cannot replace a tested release. SHA-256 detects missing or changed release files relative to the checked-in manifest. Release authenticity relies on obtaining the repository from a trusted source.
