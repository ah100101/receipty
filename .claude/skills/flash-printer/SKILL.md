---
name: flash-printer
description: Add a physical Receipty printer (an ESP32-S3 board plus a USB receipt printer) to a Vercel Receipty deployment with `pnpm flash-printer`, troubleshoot it, and answer questions about how printer setup works. Use when someone wants to flash, set up, add, enroll, reflash, ship, move or give away a printer board, or asks what the board stores, how Vercel auth works during flashing, what rerunning the command does, or why the setup works the way it does.
---

# Add a Receipty printer

`pnpm flash-printer` flashes and permanently enrolls a board over USB in ~15 seconds. Once done, plug it into a printer now or put it straight into a shipping box—there is no expiration.

## Before running it

Check each item and fix what is missing before starting:

1. Repository root, dependencies installed (`pnpm install --frozen-lockfile`).
2. `pnpm exec vercel whoami` succeeds and `.vercel/project.json` exists (`pnpm exec vercel login && pnpm exec vercel link`).
3. Secure Backend Access with OIDC Federation and System Environment Variables are enabled on the Vercel project (default for Receipty deployments).
4. `uv --version` succeeds. If not: install uv from https://docs.astral.sh/uv/.
5. Exactly one board is connected by USB-C to its right (`Power` / UART) port (`ls /dev/cu.usb*` on macOS). No receipt printer needs to be attached during flashing.

Flashing erases the board. Ask before flashing a board that may hold something the person wants to keep.

## Running it

- Production: `pnpm flash-printer`
- This branch's Vercel preview: `pnpm flash-printer --preview`
- Local Wi-Fi only, no service: `uv run scripts/flash.py`
- List or revoke enrolled boards: `pnpm printers [--preview] [--all]` and `pnpm printers revoke <device-id-or-prefix> [--preview]`
- Upgrade an existing `v0.5` board to `v0.6+` over USB without wiping Wi-Fi or keys: `pnpm firmware upgrade-usb --bundle firmware/releases/v0.6`

## How it works

1. **Checking this computer and Vercel project.** Verifies `uv`, the checked-in `v0.5` firmware bundle, `vercel whoami`, `.vercel/project.json`, and the deployment's canonical origin. If Vercel Deployment Protection is enabled, ensures the dedicated `"Receipty printers"` automation bypass exists.
2. **Verifying Vercel project authorization.** Obtains a Vercel CLI OIDC token for the linked project, exchanges it for an audience pinned to `<origin>/api/printer-enrollments`, and checks `GET /api/printer-enrollments` (`204`) before touching the board. No enrollment env var and no redeploy are needed.
3. **Flashing permanent identity onto the board.** Reads the board's chip ID, generates a unique permanent ECDSA P-256 key pair in memory, and runs `scripts/flash.py` to erase household NVS and write `v0.5` firmware (with the built-in Mozilla TLS root bundle), the service origin, `device_id`, `signing_key`, and the Wi-Fi setup receipt.
4. **Saving the public key on the deployment.** Calls `POST /api/printer-enrollments` with the board's `deviceId`, `chipId`, `publicKey`, and a `direct-enroll` proof signature. The server verifies the Vercel OIDC token and key proof, saves the permanent public key in Postgres, and retires any earlier registration for that physical chip.
5. **Ready immediately or months later.** Unplug USB and either connect it to a printer now or box it up. Whenever it first joins home Wi-Fi, it authenticates with its permanent key and prints **Make this printer yours**.

## When something fails

| Symptom | Cause and fix |
| --- | --- |
| Answered 404 or 405 on `/api/printer-enrollments` | The deployment runs older code. Deploy the latest code or use `--preview`. |
| Answered 503 (`VERCEL_PROJECT_ID` missing) | Enable **Automatically expose System Environment Variables** in Vercel project settings and redeploy. |
| Answered 401 (`Vercel project authentication failed`) | Run `pnpm exec vercel login` and verify your account has access to the linked Vercel project with OIDC Federation enabled. |
| Flashed, but saving the key failed | Keep the board plugged into USB (do not move it to a printer yet) and rerun `pnpm flash-printer`. |
| The installer could not find the board | Use a data-capable USB-C cable on the right (`Power` / UART) port and connect only one board. |
| No Wi-Fi receipt prints later | Check printer power, paper and lid, and that its cable is in the board's left (`Printer`) port. |
| The board never prints **Make this printer yours** | The home network must be 2.4 GHz. Check logs with `uv run --with platformio==6.1.18 python -m platformio device monitor -p PORT -b 115200`. |

## Three ways to start again

| Do this | What happens |
| --- | --- |
| Run `pnpm flash-printer` | Generates a fresh permanent key, flashes the board, and immediately retires its earlier registration and household on the server. |
| Hold BOOT for 30 seconds while it runs | Forgets Wi-Fi and household; once back online, closes the old household before printing a new claim receipt. |
| Hold BOOT for 5 seconds while it runs | Changes Wi-Fi only; keeps the existing household. |
