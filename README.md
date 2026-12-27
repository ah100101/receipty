# Receipty

Receipty connects a USB receipt printer to home Wi-Fi through an ESP32-S3. The printer itself guides first-time setup, even before the board has internet access.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty&project-name=receipty&repository-name=receipty&env=BETTER_AUTH_SECRET,RECEIPTY_MONTHLY_AI_ALLOWANCE_USD&envDefaults=%7B%22RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%22%3A%225%22%7D&envDescription=BETTER_AUTH_SECRET%3A%20random%2032%2B%20character%20secret%20from%20openssl%20rand%20-base64%2032.%20RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%3A%20monthly%20AI%20allowance%20per%20printer%20in%20USD.&envLink=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty%23deploy-your-own&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

For first-time installation, development, custom builds and release packaging, follow the [commands by scenario](docs/workflows.md).

Receipty ships a standalone print service with REST, MCP, and a printer console, and defaults to full mode with the conversation-first web app, Notes, To-do lists, Camera, Photo Booth, Groups, and Eve. Both modes support external agents over MCP. See the [architecture and system diagram](docs/architecture.md), [product scope](docs/product-scope.md) and [design language](docs/design.md).

## How a receipt reaches the printer

The ESP32 starts every connection. Each receipt waits as a print job in Postgres for up to seven days from submission. When the board comes back online, it asks the Next.js API for work. After a month offline, only receipts sent within the last seven days are eligible to print. The home router needs no incoming connection.

1. **Register the board once during USB flashing.** `pnpm flash-printer` proves you own your Vercel project using your existing `vercel login` (OIDC token), generates a unique permanent ECDSA P-256 key pair for the board, writes the private key into the board's flash over USB, and saves the public key against that device ID in Neon Postgres. There is no expiration: the board can sit in a shipping box for months and connect whenever its recipient plugs it in. Someone who downloads the firmware cannot enroll a board without your Vercel project access.
2. **Authorize the sender.** A person claims or joins the printer with a printed invitation and a passkey. They can create a token for a script, connect their own agent over MCP, or use the full web app and Eve. The service renders the document into final ESC/POS bytes and saves them with the print job in one transaction. Jobs expire seven days from submission.
3. **Authenticate the board when it comes online.** The ESP32 requests a fresh challenge and signs it with its private key. The signature covers the challenge, the device ID, and the service it is contacting. The API checks the signature with the registered public key and issues a five-minute token. The board keeps the token in memory, sends it with its HTTPS requests, and signs a new challenge when the token expires.
4. **Fetch only this printer’s job.** On every poll, download, and acknowledgment, the API looks up the token, checks its expiry and the device’s revocation status, and gets the printer from that registration. An empty poll returns HTTP `204`. When work is ready, the API returns the ID of the oldest waiting job for the printer's current household. When the board requests the bytes, the API leases the job for 120 seconds. Even if printer A learns printer B’s job ID, the API checks the job’s printer again before allowing A to download or acknowledge it.
5. **Deliver the bytes and report the outcome.** The ESP32 streams the bytes over USB. The Rongta prints the raster and cuts the paper if the job includes a cut command. Once USB accepts the full transfer, the board reports delivery to the API, which records that USB accepted the job. If the printer cuts the receipt and the acknowledgment is lost, the lease can expire and the same receipt may print again. Expired jobs are never offered.

The device token is a short-lived bearer credential. Anyone holding a copy could act as that printer until expiry or revocation. The board’s private signing key is what lets it obtain the next token. [Device protocol and household access design](docs/hosted-access.md)

## Develop with a virtual printer

Clone your repository, link it once (`pnpm install --frozen-lockfile && pnpm exec vercel login && pnpm exec vercel link`), set `RECEIPTY_VIRTUAL_PRINTERS=1` in your Vercel project's **Development** environment, then run `pnpm dev` and open `http://localhost:3000/dev/printers`. It runs the web app and Eve with your project's development settings and database ([Develop the web app](docs/workflows.md#develop-the-web-app)). Start a printer and print the QR reference receipt. The virtual bridge signs in to the actual device API, polls for print jobs and saves the accepted receipt before acknowledging. The receipt image opens as a downloadable PNG. [Setup, tests and limitations](docs/virtual-printers.md)

## Print from a script

A member creates a token on **Printer console** → **Manage connections** (under **Script token**) and posts a document to the REST API. A retried request with the same `Idempotency-Key` returns the first job instead of printing twice. [Commands](docs/workflows.md#print-from-a-script)

## Chat with the built-in agent

In full mode each member has a private chat with their printer. The agent, Eve, answers, remembers what you tell it and prints immediately to your printer when you ask (and waits for your confirmation before sending to a group). The operator sets the model and each printer's monthly allowance. [Setup](docs/workflows.md#chat-with-eve)

## Print from your own agent

The same page shows the installation's MCP address. Add it to Claude, ChatGPT or another agent, sign in with your passkey and choose a printer. The agent can then preview receipts, print them and check on its own prints. [Steps](docs/workflows.md#print-from-your-own-agent)

## Groups, photos, notes and lists

In full mode, printers join groups through printed invites. Members send a receipt to a whole group, some of its printers or one person, and scanning the receipt's QR code opens the composer back to that person or printer. The Camera and the Photo Booth print photos, the booth with captions and a keepsake of the color photos. Each member also keeps notes and to-do lists, alone or with everyone at a printer, and Eve can send to groups and keep notes and lists too. [Product scope](docs/product-scope.md#people-printers-and-groups)

## Bring your own hardware

| Component | Tested or required for this profile |
| --- | --- |
| Printer and paper | Tested on the Rongta 80 mm USB receipt printer, 576-dot head, with auto cutter, paper and its own 24 V supply. Other printers need ESC/POS text, GS v 0 raster, the GS V cut command and a USB Printer Class interface (protocol 1 or 2) with bulk OUT. Check receipt width and cutter behavior on the actual unit. |
| Bridge | Tested on the Freenove ESP32-S3-WROOM Board Lite (8 MB N8R8 or 16 MB N16R8). Compatible boards need the S3's native USB host pins, a host-capable connection supplying VBUS, a separate UART flashing connection and an active-low BOOT button on GPIO0. The prebuilt installer flashes the 8 MB partition layout onto both 8 MB and 16 MB chips. |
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
4. Power-cycle the board. With home Wi-Fi available it reconnects quietly. On `v0.6+` firmware, if saved Wi-Fi is unreachable for ~90 seconds on boot (or ~2.5–3 minutes after a disconnect while running in hosted mode), the board keeps the saved network, opens its setup hotspot, and prints a Wi-Fi setup slip automatically—while still auto-reconnecting if the original router was only restarting.
5. **While the board is running**, hold **BOOT**, then release. After **5 seconds**, the board forgets the home Wi-Fi immediately and keeps its household (required on the shipped `v0.5` installer or when switching networks while the old Wi-Fi is still in range). After **30 seconds**, it starts over: it forgets the Wi-Fi and its household, and a new claim receipt prints once it is back online. Either way it restarts and prints its setup receipt. Repeat from step 2. A short press does nothing.

## Deploy your own

One Vercel project runs the web app and the Eve agent as two services, as `vercel.ts` describes.

### One-click deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty&project-name=receipty&repository-name=receipty&env=BETTER_AUTH_SECRET,RECEIPTY_MONTHLY_AI_ALLOWANCE_USD&envDefaults=%7B%22RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%22%3A%225%22%7D&envDescription=BETTER_AUTH_SECRET%3A%20random%2032%2B%20character%20secret%20from%20openssl%20rand%20-base64%2032.%20RECEIPTY_MONTHLY_AI_ALLOWANCE_USD%3A%20monthly%20AI%20allowance%20per%20printer%20in%20USD.&envLink=https%3A%2F%2Fgithub.com%2Fah100101%2Freceipty%23deploy-your-own&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

Clicking the button clones Receipty into your GitHub account, attaches **Neon Postgres** (`DATABASE_URL` + `DATABASE_URL_UNPOOLED`) and a **private Vercel Blob** store (`BLOB_READ_WRITE_TOKEN`, used for photos and Eve's memory), prompts for `BETTER_AUTH_SECRET` (any random 32+ character string, e.g. from `openssl rand -base64 32`) and `RECEIPTY_MONTHLY_AI_ALLOWANCE_USD` (pre-filled to `5`), runs database migrations on the first build, and deploys both the web app and Eve. Full mode also uses Vercel AI Gateway (requires AI Gateway credits/billing on your Vercel account), Vercel Sandbox, and Vercel Schedules. After deployment, clone your new repo, run `pnpm install --frozen-lockfile && pnpm exec vercel login && pnpm exec vercel link`, then run [`pnpm flash-printer`](#add-a-printer) to enroll your first board. Optionally add VAPID keys later for push notifications.

### Manual setup

1. **Import the repository into Vercel** with the repository root as the root directory. Leave **Automatically expose System Environment Variables** (`VERCEL_PROJECT_ID`) and **Secure Backend Access with OIDC Federation** enabled: the app, Eve, and the operator CLIs (`pnpm flash-printer`, `pnpm printers`, `pnpm firmware`) rely on them.
2. **Connect Postgres:** Neon via the Vercel Marketplace is the simplest option, or bring your own Postgres. Set `DATABASE_URL` for runtime queries and `DATABASE_URL_UNPOOLED` for migrations (the same URL works if your database is unpooled). Keep **production** and **preview** on separate databases—if they share one database, they also share enrolled boards and firmware rollout targets.
3. Add a random `BETTER_AUTH_SECRET` of at least 32 characters and `RECEIPTY_MONTHLY_AI_ALLOWANCE_USD` (required in full mode). Optionally set `RECEIPTY_VIRTUAL_PRINTERS=1` in Preview/Development for `/dev/printers`, and add `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (from `npx web-push generate-vapid-keys`) if you want push notifications.
4. In the project's Storage tab, attach a private Vercel Blob store (either via OIDC `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`). Paths namespace by environment automatically, and Eve stores its memory there under `{VERCEL_ENV}/eve/memory/file` — or you can connect separate stores per environment or a dedicated Eve memory store with `pnpm exec eve integration setup file-memory`.
5. Deploy, then [add a printer](#add-a-printer). Each build runs `pnpm build && pnpm db:migrate` automatically. The service's address comes from Vercel: the production domain, each preview's branch URL, or `localhost` under `vercel dev`. Eve reaches AI Gateway with Vercel's OIDC token, so no model key is needed.

## Add a printer

Clone your deployed repository, install dependencies, and link it to your Vercel project once:

```sh
git clone https://github.com/<your-user>/receipty.git
cd receipty
pnpm install --frozen-lockfile
pnpm exec vercel login
pnpm exec vercel link
```

Then connect the ESP32-S3 board by USB-C (right `Power` port) and run:

```sh
pnpm flash-printer
```

It uses your `vercel login` (Vercel OIDC) to authorize with your Vercel deployment—no extra environment variables and no redeploy. (`pnpm flash-printer`, `pnpm printers`, and `pnpm firmware` are built for Vercel deployments.) For each board, it generates a unique permanent P-256 key pair, flashes the firmware, your service URL, the private key, and the Wi-Fi setup receipt over USB, and saves the public key in Postgres. Because enrollment happens during USB flashing with no expiration, you can unplug the board and put it straight in a shipping box—whenever someone plugs it into a printer and joins home Wi-Fi, it prints **Make this printer yours**. Add `--preview` to connect the board to this branch's Vercel preview. In Claude Code, the `flash-printer` skill runs this and answers questions about how it works.

## Manage boards and over-the-air firmware updates

Use the operator CLIs from your Vercel-linked checkout (all authorized with `vercel login` OIDC):

```sh
pnpm printers                       # list active enrolled boards, status, and firmware version
pnpm printers --all                 # include revoked boards
pnpm printers revoke <device-id>    # revoke a board permanently and close its household printer
```

Boards running `v0.6+` support **signed A/B over-the-air (OTA) firmware updates** using an offline ECDSA P-256 release signing key (`~/.config/receipty/firmware-signing-key.pem`) pinned into both the firmware and server, with automatic ESP32 bootloader rollback and a 2-strike rollback circuit breaker. Existing `v0.5` boards keep running safely without interruption and can be upgraded once over USB **without erasing home Wi-Fi or device keys**:

```sh
pnpm firmware init-key                              # generate offline signing key & pin public key
pnpm firmware release v0.6 --build 6                # compile & sign firmware/releases/v0.6
pnpm firmware upgrade-usb --bundle firmware/releases/v0.6  # non-destructive USB upgrade for v0.5 boards
pnpm firmware publish v0.6                          # upload signed binary to private Vercel Blob
pnpm firmware canary <device-id> v0.7               # target one canary board first
pnpm firmware rollout v0.7                          # roll out to all eligible boards after canary confirms
pnpm firmware status                                # inspect releases and fleet versions
```

See [workflows](docs/workflows.md) for the full release and bench verification procedure.

## Repository scope

The Next.js app in `apps/web` serves the start page with passkey sign-in, the household console, the REST print API, the health check, and the device enrollment, session, poll, download and acknowledgment routes. Run `pnpm test` for fast offline unit tests (virtual printer, receipt renderer, Web Push crypto, validation) and `pnpm verify:device-auth` to exercise the device routes locally over HTTPS with two software printers. [Local auth workflow](docs/workflows.md#verify-device-authentication-locally)

The same app serves the MCP endpoint, the full household app and the internal routes for Eve, the built-in agent in `agent/`, which deploys beside it. The ESP32 installation and local setup work independently of the web app. The hosted security model is in the [device and household access design](docs/hosted-access.md).

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for checked-in third-party binary assets.
