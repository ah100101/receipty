# Receipty

Receipty connects a USB receipt printer to home Wi-Fi through an ESP32-S3. The printer itself guides first-time setup, even before the board has internet access.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty&project-name=receipty&repository-name=receipty&env=BETTER_AUTH_SECRET,RECEIPTY_MONTHLY_AI_ALLOWANCE_USD&envDefaults=%7B%22RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%22%3A%225%22%7D&envDescription=BETTER_AUTH_SECRET%3A%20random%2032%2B%20character%20secret%20from%20openssl%20rand%20-base64%2032.%20RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%3A%20monthly%20AI%20allowance%20per%20printer%20in%20USD.&envLink=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty%23deploy-your-own&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

For first-time installation, development, custom builds and release packaging, follow the [commands by scenario](docs/workflows.md).

The approved design ships one standalone print service with REST, MCP and a small printer console. Full mode adds the conversation-first web app and Eve. Both modes support people who only use their own agent. See the [architecture and system diagram](docs/architecture.md), [product scope](docs/product-scope.md) and [design language](docs/design.md).

## How a receipt reaches the printer

The ESP32 starts every connection. Each receipt waits as a print job in Postgres for up to seven days from submission. When the board comes back online, it asks the Next.js API for work. After a month offline, only receipts sent within the last seven days are eligible to print. The home router needs no incoming connection.

1. **Register the board once.** An admin gives the installer a device ID and a one-time enrollment grant. On first enrollment, the ESP32 generates a key pair and keeps the private key in its flash. It sends the grant, its public key, and a signature to the API over HTTPS. The API verifies the signature, consumes the grant, and saves the public key against that device ID in Neon Postgres. Someone who downloads the firmware or knows the device ID still needs a valid grant to enroll a new board.
2. **Authorize the sender.** A person claims or joins the printer with a printed invitation and a passkey. They can create a token for a script, connect their own agent over MCP, or use the full web app and Eve. The service renders the document into final ESC/POS bytes and saves them with the print job in one transaction. Jobs expire seven days from submission.
3. **Authenticate the board when it comes online.** The ESP32 requests a fresh challenge and signs it with its private key. The signature covers the challenge, the device ID, and the service it is contacting. The API checks the signature with the registered public key and issues a five-minute token. The board keeps the token in memory, sends it with its HTTPS requests, and signs a new challenge when the token expires.
4. **Fetch only this printer’s job.** On every poll, download, and acknowledgment, the API looks up the token, checks its expiry and the device’s revocation status, and gets the printer from that registration. An empty poll returns HTTP `204`. When work is ready, the API returns the ID of the oldest waiting job for the printer's current household. When the board requests the bytes, the API leases the job for 120 seconds. Even if printer A learns printer B’s job ID, the API checks the job’s printer again before allowing A to download or acknowledge it.
5. **Deliver the bytes and report the outcome.** The ESP32 streams the bytes over USB. The Rongta prints the raster and cuts the paper if the job includes a cut command. Once USB accepts the full transfer, the board reports delivery to the API, which records that USB accepted the job. If the printer cuts the receipt and the acknowledgment is lost, the lease can expire and the same receipt may print again. Expired jobs are never offered.

The device token is a short-lived bearer credential. Anyone holding a copy could act as that printer until expiry or revocation. The board’s private signing key is what lets it obtain the next token. [Device protocol and household access design](docs/hosted-access.md)

## Develop with a virtual printer

Run `pnpm dev` and open `http://localhost:3000/dev/printers`. It runs the web app and Eve with the project's development settings and database ([Develop the web app](docs/workflows.md#develop-the-web-app)). Start a printer and print the QR reference receipt. The virtual bridge signs in to the actual device API, polls for print jobs and saves the accepted receipt before acknowledging. The receipt image opens as a downloadable PNG. [Setup, tests and limitations](docs/virtual-printers.md)

## Print from a script

A member creates a token on the printer's **Connect** page and posts a document to the REST API. A retried request with the same `Idempotency-Key` returns the first job instead of printing twice. [Commands](docs/workflows.md#print-from-a-script)

## Chat with the built-in agent

In full mode each member has a private chat with their printer. The agent, Eve, answers, remembers what you tell it and prints after a five-second countdown you can stop. The operator sets the model and each printer's monthly allowance. [Setup](docs/workflows.md#chat-with-eve)

## Print from your own agent

The same page shows the installation's MCP address. Add it to Claude, ChatGPT or another agent, sign in with your passkey and choose a printer. The agent can then preview receipts, print them and check on its own prints. [Steps](docs/workflows.md#print-from-your-own-agent)

## Groups, photos and lists

In full mode, printers join groups through printed invites. Members send a receipt to a whole group, some of its printers or one person, and people reply on paper from the receipt's code. The Camera and the Photo Booth print photos, the booth with captions and a keepsake of the colour photos. Each member also keeps to-do lists, alone or with everyone at a printer, and Eve can send to groups and keep lists too. [Product scope](docs/product-scope.md#people-printers-and-groups)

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

Use the current checkout of main for the prebuilt installer. The first run downloads the pinned Python flashing tools via uv. The standard install verifies and writes the checked-in v0.5 images (which embed the standard Mozilla TLS root bundle), and generates a private setup receipt for the connected board. Connect one board by UART, or pass `--port PORT` to select one. Without `--service-url`, the board sets up Wi-Fi and prints locally. To connect it to a deployment, use [`pnpm flash-printer`](#add-a-printer). A person with a new board should back up any existing firmware or filesystem they want to keep. The installer rewrites the bootloader, partition table, boot selection, app0 and a 64 KiB provisioning partition. Every install also erases what the board saved for its household, including the home Wi-Fi, so a reinstalled board always starts from its Wi-Fi setup receipt.

The firmware application is shared across devices. The installer reads the chip MAC, generates the setup password and pre-renders the matching paper instructions. Each board gets its own provisioning data. A Wi-Fi reset removes the saved home network and preserves that provisioning data.

## Go from a box of parts to a receipt

1. Load paper, close the lid and power on the printer. Plug the printer cable into the bridge's **left / printer** port, then power its **right / power** port. A board without saved home Wi-Fi prints an instruction receipt.
2. Scan the QR with the phone camera and join the printed network. If the form does not open automatically, stay on that network and open `http://192.168.4.1`. The receipt includes the setup network name and password for manual entry.
3. Enter the home Wi-Fi name and password. After a wrong password, wait about 25 seconds for the form to return, then try again. On success, the board saves the network and prints **Connected to Wi-Fi** locally.
4. Power-cycle the board. With home Wi-Fi available it reconnects quietly.
5. **While the board is running**, hold **BOOT**, then release. After **5 seconds**, the board forgets the home Wi-Fi and keeps its household: use this for a new router or password. After **30 seconds**, it starts over: it forgets the Wi-Fi and its household, and a new claim receipt prints once it is back online. Either way it restarts and prints its setup receipt. Repeat from step 2. A short press does nothing.

## Deploy your own

One Vercel project runs the web app and the Eve agent as two services, as `vercel.ts` describes.

### One-click deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty&project-name=receipty&repository-name=receipty&env=BETTER_AUTH_SECRET,RECEIPTY_MONTHLY_AI_ALLOWANCE_USD&envDefaults=%7B%22RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%22%3A%225%22%7D&envDescription=BETTER_AUTH_SECRET%3A%20random%2032%2B%20character%20secret%20from%20openssl%20rand%20-base64%2032.%20RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%3A%20monthly%20AI%20allowance%20per%20printer%20in%20USD.&envLink=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty%23deploy-your-own&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

Clicking the button clones Receipty into your GitHub account, attaches **Neon Postgres** (`DATABASE_URL` + `DATABASE_URL_UNPOOLED`) and a **private Vercel Blob** store (`BLOB_READ_WRITE_TOKEN`, used for photos and Eve's memory), prompts for `BETTER_AUTH_SECRET` (any random 32+ character string, e.g. from `openssl rand -base64 32`) and `RECEIPTY_MONTHLY_AI_ALLOWANCE_USD` (pre-filled to `5`), runs database migrations on the first build, and deploys both the web app and Eve. After deployment, run [`pnpm flash-printer`](#add-a-printer) to enroll your first board, and optionally add VAPID keys later for push notifications.

### Manual setup (separate preview/development branches & optional stores)

1. Import the repository into Vercel with the repository root as the root directory. Leave Secure Backend Access with OIDC Federation on: the app and Eve use it to pass Vercel's login when they call their own deployment.
2. In Neon, create a database with three branches: production, `preview` and `development`. Add each branch's pooled `DATABASE_URL` and direct `DATABASE_URL_UNPOOLED` to the matching Vercel environment.
3. Add a different random `BETTER_AUTH_SECRET` of at least 32 characters to each environment. Add `RECEIPTY_MONTHLY_AI_ALLOWANCE_USD` once for all three, and `RECEIPTY_VIRTUAL_PRINTERS=1` once for Preview and Development. For notifications, run `npx web-push generate-vapid-keys` and add the pair as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (a secret) to Preview and Production, then a second pair to Development. Without them, the app offers no notifications.
4. Create the stores. In the project's Storage tab, create two private Blob stores and leave **Add a read-write token** unticked, so each connects with OIDC and Vercel writes `BLOB_STORE_ID`: `receipty-media` for Production, and `receipty-media-preview` for Preview and Development. Eve stores its memory in that same private Blob store under `{VERCEL_ENV}/eve/memory/file` automatically, or you can connect a dedicated memory store with `pnpm exec eve integration setup file-memory`.

5. Deploy, then [add a printer](#add-a-printer). Each build migrates its own environment's database. The service's address comes from Vercel: the production domain, each preview's branch URL, or `localhost` under `vercel dev`. Eve reaches AI Gateway with Vercel's OIDC token, so no model key is needed.

## Add a printer

With a board connected by USB-C and the repository linked to your Vercel project, run:

```sh
pnpm flash-printer
```

If `RECEIPTY_PRINTER_ENROLLMENT_KEY` is set in your shell and accepted by the deployment, it reuses that key without redeploying. Otherwise (or with `--rotate-key`), it generates a fresh enrollment key, saves it as a sensitive Vercel environment variable, and redeploys. It then registers the board, installs the firmware, and waits while you set up Wi-Fi from your phone so the printer prints **Make this printer yours**. Add `--preview` to connect the board to this branch's preview, or `--origin https://...` for a non-Vercel host. In Claude Code, the `flash-printer` skill runs this and answers questions about how it works.

## Repository scope

The Next.js app in `apps/web` serves the start page with passkey sign-in, the household console, the REST print API, the health check, and the device enrollment, session, poll, download and acknowledgment routes. Run `pnpm test` for fast offline unit tests (virtual printer, receipt renderer, Web Push crypto, validation) and `pnpm verify:device-auth` to exercise the device routes locally over HTTPS with two software printers. [Local auth workflow](docs/workflows.md#verify-device-authentication-locally)

The same app serves the MCP endpoint, the full household app and the internal routes for Eve, the built-in agent in `agent/`, which deploys beside it. The ESP32 installation and local setup work independently of the web app. The hosted security model is in the [device and household access design](docs/hosted-access.md).

## License

MIT. See [LICENSE](LICENSE).
