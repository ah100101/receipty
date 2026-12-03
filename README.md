# Receipty

Receipty connects a USB receipt printer to home Wi-Fi through an ESP32-S3. The printer itself guides first-time setup, even before the board has internet access.

For first-time installation, development, custom builds and release packaging, follow the [commands by scenario](docs/workflows.md).

The approved design ships one standalone print service with REST, MCP and a small printer console. Full mode adds the conversation-first web app and Eve. Both modes support people who only use their own agent. See the [architecture and system diagram](docs/architecture.md), [product scope](docs/product-scope.md), [design language](docs/design.md) and [build plan](docs/build-plan.md) for planned work.

## How a receipt reaches the printer

The ESP32 starts every connection. Each receipt waits as a print job in Postgres for up to seven days from submission. When the board comes back online, it asks the Next.js API for work. After a month offline, only receipts sent within the last seven days are eligible to print. The home router needs no incoming connection.

1. **Register the board once.** An admin gives the installer a device ID and a one-time enrollment grant. On first enrollment, the ESP32 generates a key pair and keeps the private key in its flash. It sends the grant, its public key, and a signature to the API over HTTPS. The API verifies the signature, consumes the grant, and saves the public key against that device ID in Neon Postgres. Someone who downloads the firmware or knows the device ID still needs a valid grant to enroll a new board.
2. **Authorize the sender.** A person claims or joins the printer with a printed invitation and a passkey. They can create a token for a script, connect their own agent over MCP, or use the full web app and Eve. The service renders the document into final ESC/POS bytes and saves them with the print job in one transaction. Jobs expire seven days from submission.
3. **Authenticate the board when it comes online.** The ESP32 requests a fresh challenge and signs it with its private key. The signature covers the challenge, the device ID, and the service it is contacting. The API checks the signature with the registered public key and issues a five-minute token. The board keeps the token in memory, sends it with its HTTPS requests, and signs a new challenge when the token expires.
4. **Fetch only this printer’s job.** On every poll, download, and acknowledgment, the API looks up the token, checks its expiry and the device’s revocation status, and gets the printer from that registration. An empty poll returns HTTP `204`. When work is ready, the API returns the ID of the oldest waiting job for the printer's current household. When the board requests the bytes, the API leases the job for 120 seconds. Even if printer A learns printer B’s job ID, the API checks the job’s printer again before allowing A to download or acknowledge it.
5. **Deliver the bytes and report the outcome.** The ESP32 streams the bytes over USB. The Rongta prints the raster and cuts the paper if the job includes a cut command. Once USB accepts the full transfer, the board reports delivery to the API, which records that USB accepted the job. If the printer cuts the receipt and the acknowledgment is lost, the lease can expire and the same receipt may print again. Expired jobs are never offered.

The device token is a short-lived bearer credential. Anyone holding a copy could act as that printer until expiry or revocation. The board’s private signing key is what lets it obtain the next token. [Device protocol and household access design](docs/hosted-access.md)

## Bench evidence

Rows that mention Vercel Queues used the earlier delivery path. Jobs now wait in Postgres, and the board's protocol is unchanged.

| Path tested | What we observed |
| --- | --- |
| **Claim slip → passkey → printer console** | On November 28, the operator claimed the desk printer from its paper QR code using their phone. The protected preview recorded one member for that printer. The same phone also signed back in with a passkey while the virtual printer was paused. [Physical claim test](docs/bench.md#physical-printer-claim) |
| **Vercel Queues → ESP32 → paper** | A protected staged deployment queued a marked receipt before the board enrolled. The Freenove signed in, streamed it to the Rongta and acknowledged it. The operator confirmed one matching slip and cut. After a reset the board signed in again and its queue was empty. A second software printer could neither fetch the job nor acknowledge its lease. [Hosted queue bench](docs/bench.md#hosted-queue-to-paper) |
| **Hosted API → authenticated ESP32 poll** | The Freenove enrolled against the production Next.js API and Neon through a temporary HTTPS relay on the Mac. The Mac supplied the Vercel Deployment Protection credential. The ESP32 proved its own identity to Receipty. After reboot it rejoined Wi-Fi and received an authenticated `204` in 7.8 seconds. It renewed after natural session expiry, and revocation denied its next poll and challenge. The hosted queue was empty throughout. [Hardware bench](docs/bench.md#physical-esp32-against-protected-vercel-through-the-mac) |
| **Two devices using the hosted API** | Two simulated printers enrolled independently. Reused grants and challenges were rejected. Revoking one printer stopped its polls while the other continued to receive `204`. [Hosted auth bench](docs/bench.md#hosted-software-printer-authentication) |
| **ESP32 Wi-Fi → protected Vercel → USB** | With the Mac relay off, the board authenticated directly, fetched the queued bytes and received an empty poll after acknowledgment. The operator confirmed the marked slip and cut. The bypass was loaded into RAM over UART for this bench run. [Direct hardware bench](docs/bench.md#direct-esp32-to-protected-vercel) |
| **Printer power-cycle recovery** | With the ESP32 running, the Rongta was switched off and back on. The board found it again and delivered the original queued receipt once. [Hardware bench](docs/bench.md#printer-power-cycle-with-the-esp32-running) |
| **Hosted retry and full-width raster** | With the first acknowledgment deliberately dropped, the board printed the same marker twice and acknowledged the retry. A separate 84,748-byte image-and-QR receipt reached the same printer and cut cleanly. [Hardware evidence](docs/bench.md#lost-acknowledgment-and-full-width-hosted-raster) |
| **Queued bytes → ESP32 → paper** | A separate Python test service queued a fixed raster receipt. Using the earlier bearer-secret firmware, the ESP32 polled, downloaded the bytes, streamed them to the Rongta over USB, and acknowledged delivery. We saw the receipt and cut on paper, and the next poll was empty. [USB print bench](docs/bench.md#6-test-the-direct-printer-cable-and-ota) |

For repeatable direct Wi-Fi tests, the [test flash](docs/workflows.md#flash-the-desk-board-for-protected-vercel-tests) stores a dedicated Vercel bypass in the desk board’s provisioning partition so it can reboot unattended. Every hosted test uses the Vercel bypass, including device-auth denial checks. Production rollout is where devices switch to their own credentials alone. The checked-in v0.2 release signs in with the board's own key.

## Develop with a virtual printer

Run `pnpm dev` and open `http://localhost:3000/dev/printers`. It runs the web app and Eve with the project's development settings and database ([Develop the web app](docs/workflows.md#develop-the-web-app)). Start a printer and print the QR reference slip. The virtual bridge signs in to the actual device API, polls for print jobs and saves the accepted receipt before acknowledging. The receipt image opens as a downloadable PNG. [Setup, tests and limitations](docs/virtual-printers.md)

## Print from a script

A member creates a token on the printer's **Connect** page and posts a document to the REST API. A retried request with the same `Idempotency-Key` returns the first job instead of printing twice. [Commands](docs/workflows.md#print-from-a-script)

## Chat with the built-in agent

In full mode each member has a private chat with their printer. The agent, Eve, answers, remembers what you tell it and prints after a five-second countdown you can stop. The operator sets the model and each printer's monthly allowance. [Setup](docs/workflows.md#chat-with-eve)

## Print from your own agent

The same page shows the installation's MCP address. Add it to Claude, ChatGPT or another agent, sign in with your passkey and choose a printer. The agent can then preview slips, print them and check on its own prints. [Steps](docs/workflows.md#print-from-your-own-agent)

## Groups, photos and lists

In full mode, printers join groups through printed invites. Members send a slip to a whole group, some of its printers or one person, and people reply on paper from the slip's code. The Camera and the Photo Booth print photos, the booth with captions and a keepsake of the colour photos. Each member also keeps to-do lists, alone or with everyone at a printer, and Eve can send to groups and keep lists too. [Decisions](docs/build-plan.md#household-and-social)

## Bring your own hardware

| Component | Tested or required for this profile |
| --- | --- |
| Printer and paper | Tested on the Rongta 80 mm USB receipt printer, 576-dot head, with auto cutter, paper and its own 24 V supply. Other printers need ESC/POS text, GS v 0 raster, the GS V cut command and a USB Printer Class interface (protocol 1 or 2) with bulk OUT. Check receipt width and cutter behavior on the actual unit. |
| Bridge | Tested on the Freenove ESP32-S3-WROOM Board Lite, 8 MB flash. Compatible boards need the S3's native USB host pins, a host-capable connection supplying VBUS, a separate UART flashing connection and an active-low BOOT button on GPIO0. The installer targets this 8 MB flash layout. |
| Printer cable | USB-C to standard USB-B data cable. On the Freenove, orient the metal shield up with both sockets toward you. The left socket goes to the printer. |
| Board power | 5 V USB charger and cable into the right socket, below BOOT / IO0. For flashing, connect this same socket to your computer with a USB data cable. |
| Phone and network | A camera that can scan a Wi-Fi QR code and a 2.4 GHz home network using a personal password or open access. The setup hotspot works before the home network is available. |

## Install the device firmware

From the repository root with Python package manager `uv` installed, run:

```sh
uv run scripts/flash.py
```

Use the current checkout of main for the prebuilt installer. The first run downloads the pinned Python flashing tools via uv. The standard install verifies and writes the checked-in v0.3 images, and generates a private setup slip for the connected board. Connect one board by UART, or pass `--port PORT` to select one. Without `--service-url`, the board sets up Wi-Fi and prints locally. To connect it to a deployment, use [`pnpm flash-printer`](#add-a-printer). A person with a new board should back up any existing firmware or filesystem they want to keep. The installer rewrites the bootloader, partition table, boot selection, app0 and a 64 KiB provisioning partition. The latter occupies the beginning of the spike layout's former SPIFFS area. Every install also erases what the board saved for its household, including the home Wi-Fi, so a reinstalled board always starts from its Wi-Fi setup slip.

The firmware application is shared across devices. The installer reads the chip MAC, generates the setup password and pre-renders the matching paper instructions. Each board gets its own provisioning data. A Wi-Fi reset removes the saved home network and preserves that provisioning data.

## Go from a box of parts to a receipt

1. Load paper, close the lid and power on the printer. Plug the printer cable into the bridge's **left / printer** port, then power its **right / power** port. A board without saved home Wi-Fi prints an instruction slip.
2. Scan the QR with the phone camera and join the printed network. If the form does not open automatically, stay on that network and open `http://192.168.4.1`. The slip includes the setup network name and password for manual entry.
3. Enter the home Wi-Fi name and password. After a wrong password, wait about 25 seconds for the form to return, then try again. On success, the board saves the network and prints **Connected to Wi-Fi** locally.
4. Power-cycle the board. With home Wi-Fi available it reconnects quietly.
5. **While the board is running**, hold **BOOT**, then release. After **5 seconds**, the board forgets the home Wi-Fi and keeps its household: use this for a new router or password. After **30 seconds**, it starts over: it forgets the Wi-Fi and its household, and a new claim slip prints once it is back online. Either way it restarts and prints its setup slip. Repeat from step 2. A short press does nothing.

## Deploy your own

One Vercel project runs the web app and the Eve agent as two services, as `vercel.ts` describes. Set up a new one once:

1. Import the repository into Vercel with the repository root as the root directory. Leave Secure Backend Access with OIDC Federation on: the app and Eve use it to pass Vercel's login when they call their own deployment.
2. In Neon, create a database with three branches: production, `preview` and `development`. Add each branch's pooled `DATABASE_URL` and direct `DATABASE_URL_UNPOOLED` to the matching Vercel environment.
3. Add a different random `BETTER_AUTH_SECRET` of at least 32 characters to each environment. Add `RECEIPTY_MONTHLY_AI_ALLOWANCE_USD` once for all three, and `RECEIPTY_VIRTUAL_PRINTERS=1` once for Preview and Development. For notifications, run `pnpm --filter @receipty/web exec web-push generate-vapid-keys` and add the pair as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (a secret) to Preview and Production, then a second pair to Development. Without them, the app offers no notifications.
4. Create the stores. In the project's Storage tab, create two private Blob stores and leave **Add a read-write token** unticked, so each connects with OIDC and Vercel writes `BLOB_STORE_ID`: `receipty-media` for Production, and `receipty-media-preview` for Preview and Development. Then connect Eve's memory store with `pnpm exec eve integration setup file-memory`.

5. Deploy, then [add a printer](#add-a-printer). Each build migrates its own environment's database. The service's address comes from Vercel: the production domain, each preview's branch URL, or `localhost` under `vercel dev`. Eve reaches AI Gateway with Vercel's OIDC token, so no model key is needed.

## Add a printer

With a board connected by USB-C and the repository linked to your Vercel project, run:

```sh
pnpm flash-printer
```

It creates a fresh printer enrollment key, saves it to your Vercel project and redeploys, registers the board, installs the firmware, and waits while you set up Wi-Fi from your phone. The printer then prints **Make this printer yours**. Nothing secret is saved on your computer, and running it again leaves boards that are already set up working. Add `--preview` to connect the board to this branch's preview. In Claude Code, the `flash-printer` skill runs this and answers questions about how it works.

## Repository scope

The Next.js app in `apps/web` serves the start page with passkey sign-in, the household console, the REST print API, the health check, and the device enrollment, session, poll, download and acknowledgment routes. Run `pnpm verify:device-auth` to exercise the service locally with two software printers. The firmware uses these Next.js routes. [Local auth workflow](docs/workflows.md#verify-device-authentication-locally) The same app serves the MCP endpoint, the full household app and the internal routes for Eve, the built-in agent in `agent/`, which deploys beside it. The ESP32 installation and local setup work independently of the web app. [Bench evidence](docs/bench.md) · [Friction log](docs/bench.md#friction-log)

To run the signed device enrollment and empty-poll test with a real ESP32 and your Mac, follow the [LAN hardware bench procedure](docs/workflows.md#test-one-esp32-against-a-mac-on-the-lan).

The hosted security model is in the [device and household access design](docs/hosted-access.md). The build order is in the [build plan](docs/build-plan.md), and the unattended hardware tests are in the [bench record](docs/bench.md#unattended-test-plan).

## License

MIT. See [LICENSE](LICENSE).
