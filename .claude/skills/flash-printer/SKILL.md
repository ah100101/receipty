---
name: flash-printer
description: Add a physical Receipty printer (an ESP32-S3 board plus a USB receipt printer) to a Receipty deployment with `pnpm flash-printer`, troubleshoot it, and answer questions about how printer setup works. Use when someone wants to flash, set up, add, enroll, reflash, move or give away a printer board, or asks what the board stores, why adding a board needs a key, what rerunning the command does, or why the setup works the way it does.
---

# Add a Receipty printer

`pnpm flash-printer` takes a blank board to a printed **Make this printer yours** slip.

## Before running it

Check each item and fix what is missing before starting:

1. Repository root, dependencies installed (`pnpm install --frozen-lockfile`).
2. For Vercel deployments: `pnpm exec vercel whoami` succeeds and `.vercel/project.json` exists. For self-hosted deployments: pass `--origin https://your-host` with `RECEIPTY_PRINTER_ENROLLMENT_KEY` in the shell.
3. `uv --version` succeeds. If not: install uv from https://docs.astral.sh/uv/.
4. Exactly one board is connected by USB-C to its UART port (`ls /dev/cu.usb*` on macOS). The printer has paper, its lid is closed, and its power supply is ready.

Flashing erases the board. Ask before flashing a board that may hold something the person wants to keep.

## Running it

- Production (reuses `RECEIPTY_PRINTER_ENROLLMENT_KEY` from env without redeploying, or generates & redeploys if unset): `pnpm flash-printer`
- Force rotating the enrollment key on Vercel: `pnpm flash-printer --rotate-key`
- This branch's preview: `pnpm flash-printer --preview`
- Self-hosted deployment: `RECEIPTY_PRINTER_ENROLLMENT_KEY=... pnpm flash-printer --origin https://your-host`
- Local Wi-Fi only, no service: `uv run scripts/flash.py`

## How it works

1. **Checking this computer.** Verifies `uv`, the checked-in `v0.5` firmware bundle, and target origin.
2. **Enrollment key check (or rotation).** If `RECEIPTY_PRINTER_ENROLLMENT_KEY` is in the shell and `GET /api/printer-enrollments` returns `204`, the command skips rotating the key and skips redeploying. Otherwise on Vercel it creates a fresh random key, saves it as sensitive, redeploys, and waits until `GET /api/printer-enrollments` returns `204`.
3. **Registering this board.** Reads the board's chip ID and calls `POST /api/printer-enrollments` to mint a one-hour one-time grant.
4. **Installing the firmware.** `scripts/flash.py` verifies the chip ID, erases household NVS, and writes `v0.5` firmware (which uses the built-in ESP32 root CA bundle unless `--ca-pem` is given), the service origin, the grant, and the Wi-Fi setup slip.
5. **Getting the printer online.** Once the board joins home Wi-Fi, it enrolls its board-generated P-256 key, sets `claim_due`, and prints **Make this printer yours**.

## When something fails

| Symptom | Cause and fix |
| --- | --- |
| Answered 404 or 405 when checking the key | The deployment runs older code without `GET /api/printer-enrollments`. Deploy the latest code or use `--preview`. |
| The installer could not find the board | Use a data-capable USB-C cable on the UART port and connect only one board. |
| No Wi-Fi slip prints | Check printer power, paper and lid, and that its cable is in the board's left port. |
| The board never registers | The home network must be 2.4 GHz. Check logs with `uv run --with platformio==6.1.18 python -m platformio device monitor -p PORT -b 115200`. |
| Vercel refused a request | Run `pnpm exec vercel whoami` and confirm the account can manage the project's settings. |

## Three ways to start again

| Do this | What happens |
| --- | --- |
| Run `pnpm flash-printer` | Registers the board afresh. Once online, its earlier registration is retired and a new claim slip prints. |
| Hold BOOT for 30 seconds while it runs | Forgets Wi-Fi and household; once back online, closes the old household before requesting a new claim slip. |
| Hold BOOT for 5 seconds while it runs | Changes Wi-Fi only; keeps the existing household. |
