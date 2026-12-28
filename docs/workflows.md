# Receipty workflows

Run commands from the repository root. Use the commit containing this guide or later on main. The release bundle in `firmware/releases/v0.5/` contains the shared binaries. No per-device provisioning image is shipped.

## Repository layout

```text
apps/web/app/             Next.js App Router UI and API routes
agent/                    Built-in Eve agent service (tools, hooks, schedules, memory)
firmware/src/             ESP32 application source
firmware/releases/v0.5/   bootloader, partition table, OTA selection, app and SHA-256 manifest
scripts/flash.py          verify, provision and install a bundle
scripts/build_firmware.py compile and package a new bundle
docs/                     architecture, design and operating guides
```

Device auth handlers live under `apps/web/app/api/device/`. The prebuilt firmware signs in to the service as a device with its own key. Its Wi-Fi onboarding works without a service.

## Dependencies by role

| Role | Install on the workstation | Resolved by the repo |
| --- | --- | --- |
| Firmware user | Git, uv, USB serial access | uv supplies a compatible Python (3.10–3.13), esptool 5.6.0, Espressif NVS generator 0.3.0, and qrcode 8.2. |
| Web contributor | Git, Node 24 and pnpm 10.28.2 | The pnpm lockfile pins Next.js, React, React DOM, TypeScript and type packages. |
| Firmware contributor | Same as firmware user | The build script installs PlatformIO 6.1.18 and pip 25.3 for its toolchain bootstrap. The firmware project selects Espressif32 6.12.0 and its framework and compiler packages. |

## Install or reinstall a prebuilt release

1. Clone the repository from its Git remote, enter `receipty`, and run `uv run scripts/flash.py --verify-only`. This checks SHA-256, required images, partition layout and flash bounds without touching USB. For a local clone, use `git clone /path/to/receipty receipty-clean` and enter that directory.
2. Back up anything you want to keep on the board before installation. Connect the supported 8 MB (`N8R8`) or 16 MB (`N16R8`) ESP32-S3 by UART. Run `uv run scripts/flash.py`. If several serial devices are available, use `uv run scripts/flash.py --port PORT` with the board's port, such as `COM4` or `/dev/cu.usbmodem…`. Provisioning uses the actual board MAC.
3. Connect the powered receipt printer to OTG and power the board. Follow the printed receipt. Check that the setup page accepts Wi-Fi and the local confirmation receipt prints. A connected print service is optional.
4. For a reinstall, use the same flash command. It regenerates the setup-receipt password and erases the saved home Wi-Fi, so onboarding repeats from the setup receipt.
5. For a service-enabled install, run `pnpm flash-printer` instead. It authenticates with your Vercel project login, flashes this same bundle with a unique permanent P-256 key, and registers the board immediately with no expiration—ready to use now or box for later. [Add a printer](../README.md#add-a-printer)

A developer who already uses the pnpm workspace can run `pnpm flash` with the same arguments. Firmware users can skip the web dependencies entirely.

## Validate a truly fresh board

Use a blank spare if available. For a deliberately destructive test on a backed-up bench board, identify its UART port and MAC with `uvx --from esptool==5.6.0 esptool --chip esp32s3 --port PORT flash-id`. After confirming the physical target, run `uvx --from esptool==5.6.0 esptool --chip esp32s3 --port PORT erase-flash`. A full erase removes the current firmware, Wi-Fi settings and provisioning.

From a fresh clone, install the prebuilt firmware with `uv run scripts/flash.py --port PORT`. A passing run produces the QR receipt on the first boot with the printer attached. Enter a wrong home Wi-Fi password once, wait about 25 seconds, then enter the right password and check the confirmation receipt. Power-cycle for quiet reconnection, then reset with BOOT and repeat setup. USB power from your computer is fine for this walkthrough.

## Develop the web app

Use [the virtual printer workflow](virtual-printers.md) to print from a local app and inspect the resulting paper.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Run `vercel login` and `vercel link` once first. `pnpm dev` runs `pnpm dev:all`, which runs `vercel dev`. It starts the web app and the Eve agent as `vercel.ts` describes them, routes `/eve/v1/*` to Eve, connects the app to Eve over its private binding, and gives both the project's Development values: the development database, the development Blob store and a fresh token for AI Gateway and Blob. Nothing is written to disk. `vercel dev` refuses to start when the `dev` script itself calls it, so that call lives in `dev:all`.

The service's address is the one `vercel dev` listens on, http://localhost:3000 by default. Passkeys, device signatures and printed links bind to it.

When a branch adds a migration, apply it to the development database with `pnpm exec vercel env run -- pnpm db:migrate`. Previews and production migrate in their builds.

There is no `.env.local` in Vercel-linked workflows; every environment's values live in the Vercel project. See `.env.example` for the full list of variables when self-hosting outside Vercel.

Open http://localhost:3000 for the welcome page and http://localhost:3000/dev/printers for virtual printers. Run `curl -fsS http://localhost:3000/api/health` to check the web service.

## Claim a printer and sign back in

1. Run `pnpm dev` from the repository root.
2. Open http://localhost:3000/dev/printers, start a virtual printer and choose **Print claim receipt**. Under the receipt, choose **Open the link on this receipt**. Scanning a localhost URL on a separate phone would address the phone itself. For a phone, use the hosted deployment.
3. Enter your name and choose **Create passkey and claim**. Name the printer, open Account, sign out, and return from the homepage. One enrolled printer can have only one successful first claim per ownership period. An already signed-in person can use the same flow to claim another printer.
4. For a live deployment, follow [Deploy your own](../README.md#deploy-your-own). Passkeys bind to the production domain, and on a preview to its branch URL. Adding or changing the production domain changes that address, so earlier passkeys and enrolled boards stop matching.

For a two-person test on one Mac, use a second browser profile, which keeps its own passkeys. Print a member invitation from the printer's Settings, then open the link under that receipt in the second profile.

To start a printer over, or hand it to a new household, hold its button for 30 seconds while the board is running. The board forgets its Wi-Fi and prints the setup receipt. Once it is back online, the current household loses the printer and everything that came with it, and a new claim receipt prints. Reinstalling with `pnpm flash-printer` ends the same way, retiring the board's earlier printer and household immediately once the board's new key is registered. On a virtual printer, open **Printer conditions** and choose **Hold the button 30 seconds**.

A signed-in member can print a member invite from **Printer settings** → **People at this printer** → **Print a member invite**. Each receipt admits one person within 30 minutes. **Leave printer** ends that person’s access and invalidates their outstanding invitations. The account and its passkeys remain available.

The claim lives for 30 minutes. A replacement invalidates the earlier receipt. The firmware requests a fresh claim receipt after an unclaimed board reconnects to Wi-Fi once an earlier claim expires (e.g. after a 5-second BOOT hold), or after a 30-second BOOT ownership reset.

## Chat with Eve

Eve is the built-in agent. In full mode each member has a private chat with each of their printers at `/printers/PRINTER_ID`, and the printer console links to it.

1. Run `pnpm dev` and claim a virtual printer as above. Eve reaches AI Gateway with the Vercel OIDC token that `pnpm dev` pulls.
2. Open the chat and ask for a receipt. Own-printer prints queue immediately with a folded **Print a receipt** preview.
3. Ask Eve to send a receipt to a group, or to add tasks to a list. A receipt for other people shows its rendered preview, destination, and any hidden messages or QR links, waiting until you press **Send to N printers**.

Locally Eve's memory lives in the agent process and is gone when it stops. A deployment keeps it in private Vercel Blob storage — either in the project's main private Blob store under `{VERCEL_ENV}/eve/memory/file` automatically, or in a dedicated store created with `pnpm exec eve integration setup file-memory`.

These settings shape Eve:

| Setting | What it does |
| --- | --- |
| `RECEIPTY_MODE=service` | Turns the chat and the social app off. Leave it unset for full mode. |
| `RECEIPTY_MONTHLY_AI_ALLOWANCE_USD` | Each printer's monthly AI allowance in dollars. Required in full mode. When a printer reaches its allowance, voice input pauses, scheduled tasks skip, Photo Booth prints without captions, and chat prints typed words directly until the first of the next month, UTC. |
| `RECEIPTY_AGENT_MODEL` | An AI Gateway model ID. Defaults to `anthropic/claude-sonnet-5.5`. |
| `BLOB_STORE_ID` | Written by Vercel when a photo store connects with OIDC. Production has its own store. Previews and development share one, each in its own folder. |
| `EVE_MEMORY_BLOB_STORE_ID` / `EVE_MEMORY_BLOB_READ_WRITE_TOKEN` | Optional dedicated private Blob store for Eve's personal and household memory files. When unset, Eve falls back to the main private Blob store under `{VERCEL_ENV}/eve/memory/file`. |
| `VAPID_SUBJECT` | Optional public `https:` URL or `mailto:` contact for Web Push VAPID JWTs (defaults to the deployment's public HTTPS origin). |

## Print from a script

1. Sign in, open **Printer console** → **Manage connections**. Under **Script token**, name a token and create it. Copy the token then, because it is shown once. Save it as `RECEIPTY_TOKEN` in your shell.
2. Send a document. The token decides which printer it prints on.

   ```sh
   key=$(uuidgen)
   curl -X POST "$RECEIPTY_ORIGIN/api/v1/print-jobs" \
     -H "Authorization: Bearer $RECEIPTY_TOKEN" \
     -H "Idempotency-Key: $key" \
     -H "Content-Type: application/json" \
     -d '{"version":1,"theme":"message","elements":[{"type":"heading","text":"Hello"},{"type":"text","text":"Printed from a script."}]}'
   ```

   The response is the job: `id`, `state`, `createdAt`, `expiresAt` and `usbAcceptedAt`. A new job returns `201`. Sending the same `Idempotency-Key` and document again returns `200` with the first job, so a retry never prints twice. The same key with a different document returns `409`.
3. Read the job with `curl "$RECEIPTY_ORIGIN/api/v1/print-jobs/$JOB_ID" -H "Authorization: Bearer $RECEIPTY_TOKEN"`. `state` moves from `pending` to `sending` to `usb_accepted`. A job the printer never collects reads `expired` after seven days. `usb_accepted` means the printer took the bytes. Paper can still come out later, and a lost acknowledgment can print a receipt twice.
4. To see a receipt without printing it, post the same body to `/api/v1/print-previews`. It returns a PNG and stores nothing.

The document format is published as JSON Schema at `/api/v1/print-document-schema`. The schema is the catalog of everything a receipt can hold, and each element's description says how it prints:

- **Frames:** optional `frame` on the document (`none`, `solid`, `double`, `ticket`, or `corner-marks`).
- **Text:** `heading` (plain, boxed, inverted, banner, underlined or ribbon; small, medium or large), `text` (plain, boxed, ruled, inverted, quote, dashed or double), `caption`, `tag` (outline, solid or dashed) and `emphasis` (one big word or number: medium, large or huge; plain, boxed or inverted).
- **Structure:** `list` (bullet, numbered or checkbox), `table` (plain, ruled, boxed or dotted leader), `meter` (bar, blocks or stars), `spacer` (small, medium or large), `divider` (dashed, solid, double, thick, dotted, stars, wave or checker), and `row` and `stack` containers (plain, boxed, dashed, double or ruled).
- **Marks & images:** `date` (stamp, inverted or plain), `icon` (26 pixel icons in small, medium or large), `image` (references an existing printable `mediaId` you own, with optional `rendering`: `auto`, `line-art`, `photo`, or strict 1:1 `pixel`; local image uploads are exclusive to the built-in agent sandbox), `qr`, and `hidden`.
- Most elements take `align: "center"`.

A `hidden` element prints a QR code and a label, never its message: the code opens `/s/{printJobId}`, which shows the message to the printer's members once they sign in. A photo from the app's camera prints a code to the same page, where its full-size original downloads for 30 days. For a group message, the people who may read it in the group can open the page too.

A document that matches the schema prints, unless it is too long for the paper or holds characters the receipt fonts lack. The fonts cover Latin, Cyrillic, and standard monochrome emoji. Unsupported scripts or overlong slips are refused with what to change, such as `The printer can’t print “你” in elements[1] (text). Remove it, then try again.` Errors use `application/problem+json`. An invalid document returns `422` with one entry per bad field.

For a deployment behind Vercel Deployment Protection, replace `curl` with `pnpm exec vercel curl`, which signs in as you. Revoke a token on the same page. It also stops working when you leave the printer.

## Print from your own agent

Any agent that speaks MCP over HTTP can print: Claude, Claude Code, ChatGPT and others.

1. Sign in, open **Printer console** → **Manage connections**. Copy the MCP command or URL under **Connect with MCP**. It uses the service origin followed by `/mcp`.
2. Add that address to the agent as an MCP server. In Claude Code:

   ```sh
   claude mcp add --transport http receipty "$RECEIPTY_ORIGIN/mcp"
   ```

3. The agent opens a browser. Sign in with your passkey, choose a printer and choose **Allow access**.
4. Ask the agent to print something or check its jobs. It has six tools: `preview_document` returns the receipt's length and image, `print_document` prints it, `list_print_jobs` lists recent jobs created by that connection, `get_print_job` inspects one job's status and sanitized document, `get_printer_status` checks online/offline/quiet-hours status and pending count, and `cancel_print_job` cancels a pending job before the printer downloads it.
5. To stop it, click **Revoke** under **Connections** on the same page. Its next call is refused. Connecting again asks which printer again.

An agent identifies itself with a Client ID Metadata Document, which is how Claude, Claude Code and ChatGPT sign in today. Dynamic Client Registration is off. The endpoint answers MCP revision 2026-07-28 and, without sessions, clients that still speak a 2025 revision.

An agent cannot log in to Vercel, so Deployment Protection has to be off for the address it uses. Against a protected preview, an agent that sends custom headers can carry your development token as `x-vercel-trusted-oidc-idp-token` instead.

## Test a pull request on its preview

Every preview shares one database, separate from production's. Its settings are in [Deploy your own](../README.md#deploy-your-own). Deployments pass Vercel's login to reach themselves with their own OIDC token, so they need no shared secret. Your own scripts reach a preview with `pnpm exec vercel curl`, or with your development token from `pnpm exec vercel env run --`.

1. Open the pull request's branch URL, which looks like `https://receipty-git-BRANCH-TEAM.vercel.app`, and log in to Vercel. Passkeys bind to this address. The per-deployment address will not work for sign-in.
2. Open `/dev/printers`, start a virtual printer and choose **Print claim receipt**. Open the QR link from its paper and claim the printer with a new passkey.
3. Create a token on the **Connect** page and use the commands in [Print from a script](#print-from-a-script) with `pnpm exec vercel curl`. The virtual printer shows the receipt.

Each branch has its own address, so each branch needs a fresh virtual printer and passkey. If two open branches carry different migrations, the second preview can end up with the wrong tables. Reset the preview database from its parent in Neon, then redeploy.

## Verify device authentication locally

From the repo root with Node 24, pnpm and an OpenSSL CLI supporting `req -addext`, run:

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm verify:device-auth
```

`pnpm test` runs the fast offline unit suite (virtual printer, receipt rendering, Web Push cryptography, and validation). `pnpm verify:device-auth` builds Next.js and runs two software printer identities against the production handlers over HTTPS on loopback. It starts a temporary PostgreSQL cluster, trusts a temporary certificate inside the test client, and removes the database and certificate when the run finishes. The test issues and revokes grants through the operator CLI using credentials for that temporary database. A passing run prints four PASS lines. The expiry checks advance the stored deadlines in the test database.

## Flash the desk board for protected Vercel tests

Create a dedicated **Protection Bypass for Automation** in the Receipty Vercel project. Give it a recognizable name so it can be revoked independently. Export it as `RECEIPTY_BENCH_BYPASS_SECRET` in the shell you flash from. Do not save it in a file.

Use the shipped `v0.5` bundle (or a custom bundle built with `uv run scripts/build_firmware.py --output dist/test-flash-candidate`) and a fresh signed enrollment file. Because `v0.5` embeds the standard Mozilla TLS root bundle, `--ca-pem` is only needed for custom or local self-signed CAs. `TEST_ORIGIN` is the exact protected HTTPS deployment the board will contact; `HOSTED_ORIGIN` is the canonical service origin used to verify its signature (omit `--service-url` when they match).

```sh
uv run scripts/flash.py --test-flash "$TEST_ORIGIN" \
  --enrollment-file "$GRANT_FILE" \
  --service-url "$HOSTED_ORIGIN"
```

After boot or power loss the board reads its desk bypass from the provisioning partition and sends it over TLS to the selected deployment on each device request. It authenticates as a printer with its own key. For a production install, omit `--test-flash`: the installer rewrites the provisioning partition without the test secret, even when the variable exists on the flashing computer. Revoke the dedicated Vercel secret before releasing the board from the bench. [Vercel automation bypass settings](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

## Print one receipt on the desk board

1. Flash the desk board for the deployment using `pnpm flash-printer` (or the protected test flash above), then claim it from its paper receipt.
2. Create a script token for it and print a note with the commands in [Print from a script](#print-from-a-script). Put a unique word in the note.
3. Match the word to the cut receipt, then reset the board. Confirm a new session and an empty poll after reboot, and that the job reads `usb_accepted`.

## Power-cycle the Rongta while the ESP32 stays online

1. Use the protected desk-board setup. Open the UART monitor before the test and wait for a claimed USB printer interface and an empty authenticated poll. Opening UART on the Freenove can reset it.
2. Switch off only the Rongta’s own power supply. Leave the printer USB cable connected to the ESP32 and keep the ESP32 powered from the Mac. Wait for the disconnect event.
3. Print one note with a unique word, using [Print from a script](#print-from-a-script).
4. Restore printer power. Without touching the ESP32 or reopening UART, check for a new USB printer interface, one cut receipt with that word, full USB byte acceptance, a successful acknowledgment and an empty poll. Check the UART trace for any intervening board reset.

## Test a receipt with the lid open

1. Begin with an empty authenticated poll, paper loaded, and both devices powered. Open the paper-roll lid and leave the roll in place.
2. Print one note with a unique word, using [Print from a script](#print-from-a-script). Keep the lid open while recording the job’s download, USB acceptance and acknowledgment.
3. Close the lid with the paper end sticking out. Compare the cut receipt with the submitted note and check for one copy, one download and an empty poll. Record physical output separately from the API acknowledgment.

## Test a receipt with the roll removed

1. Start with both devices powered, the UART monitor running and an empty authenticated poll. Remove the whole paper roll and close the empty lid.
2. Print one note with a unique word, as in the lid test. Keep the roll out while recording whether USB accepts the transfer and whether the API receives an acknowledgment.
3. Replace the roll in its original orientation with paper extending past the cutter. Close the lid and check the note and the number of cut receipts. Compare the paper result with the UART trace for downloads, acknowledgments, retries and resets.

## Interrupt a raster while USB is sending it

1. Save the running application bundle and verify it with `scripts/flash.py --bundle BUNDLE --verify-only` through `uv run`. In a temporary bench build, add an 850 ms delay after each successful 1,024-byte USB transfer on the first receipt larger than 65,536 bytes. Log the first successful chunk. Keep the transfer result, reconnect and acknowledgment paths as shipped. Flash only the bench application to the board’s verified active app slot and attach UART before queuing.
2. Print a document of about 40 lines of text with [Print from a script](#print-from-a-script), so the receipt is larger than 65,536 bytes. Start it with a unique heading and end it with a matching END line. Wait for the first confirmed USB chunk, then switch off only the printer. Check the USB total is greater than zero and less than the receipt length, and that the board withholds acknowledgment.
3. Restore printer power and keep the ESP32 running. Allow the original lease to expire. Confirm the original job downloads again, USB accepts every byte, and the API acknowledges it once followed by an empty poll. Inspect the text, matching END line and final cut. A partial first strip may remain.
4. Restore the saved application image, preserving provisioning, and verify the board reauthenticates and gets an empty poll.

## Customize firmware, upgrade over USB, or roll out OTA releases

| Scenario | Command or procedure |
| --- | --- |
| Initialize offline OTA signing key (once) | `pnpm firmware init-key` (creates `~/.config/receipty/firmware-signing-key.pem` and pins public key in TypeScript + C++) |
| Build and sign a release bundle | `pnpm firmware release v0.6 --build 6` (compiles via `scripts/build_firmware.py` into `firmware/releases/v0.6/`, verifies runtime sentinel, signs `manifest.json`) |
| Validate a bundle | `uv run scripts/flash.py --bundle firmware/releases/v0.6 --verify-only` |
| Upgrade an existing `v0.5` board over USB without wiping Wi-Fi/keys | `pnpm firmware upgrade-usb --bundle firmware/releases/v0.6` (verifies on-chip 8 MB partition table, writes only `boot_app0.bin` + `firmware.bin`) |
| Publish & roll out OTA (`v0.6+`) | `pnpm firmware publish v0.7`, then `pnpm firmware canary <device-id> v0.7`, confirm via `pnpm firmware status`, then `pnpm firmware rollout v0.7` (or `pnpm firmware pause` to halt) |
| Inspect or revoke enrolled boards | `pnpm printers [--preview] [--all]` and `pnpm printers revoke <device-id-or-8+-char-prefix> [--preview]` |

Keep custom test build output in ignored `dist/`. The packaging command requires a new output directory so an accidental rebuild cannot replace a tested release. Advance `SHIPPED` in `scripts/firmware_bundle.py` only after running physical Gate 0 bench verification on hardware (USB upgrade, OTA A→B, B→A, forced rollback recovery, and power-drop resume).
