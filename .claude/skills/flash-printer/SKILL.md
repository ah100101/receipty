---
name: flash-printer
description: Add a physical Receipty printer (an ESP32-S3 board plus a USB receipt printer) to a Receipty deployment with `pnpm flash-printer`, troubleshoot it, and answer questions about how printer setup works. Use when someone wants to flash, set up, add, enroll, reflash, move or give away a printer board, or asks what the board stores, why adding a board needs a key, what rerunning the command does, or why the setup works the way it does.
---

# Add a Receipty printer

`pnpm flash-printer` takes a blank board to a printed **Make this printer yours** slip. Nothing secret is pasted or saved on the computer. The decision behind this design is the "Printer admission" row in `docs/build-plan.md`.

## Before running it

Check each item and fix what is missing before starting:

1. Repository root, dependencies installed (`pnpm install --frozen-lockfile`).
2. `pnpm exec vercel whoami` succeeds. If not: `pnpm exec vercel login`.
3. `.vercel/project.json` exists. If not: `pnpm exec vercel link` and choose the Receipty project.
4. `uv --version` succeeds. If not: install uv from https://docs.astral.sh/uv/.
5. Exactly one board is connected by USB-C to its UART port (`ls /dev/cu.usb*` on macOS). The printer has paper, its lid is closed, and its power supply is ready.

Flashing erases the board. Ask before flashing a board that may hold something the person wants to keep.

## Running it

- Production: `pnpm flash-printer`
- This branch's preview: `pnpm flash-printer --preview`
- A board for local Wi-Fi only, with no service: `uv run scripts/flash.py`

The command prints six numbered stages. Relay them to the person as they happen:

1. **Checking this computer.** Vercel sign-in, project link, uv, the firmware bundle, and the address the printer will connect to.
2. **Creating a printer enrollment key.** A fresh random key goes to the linked Vercel project as `RECEIPTY_PRINTER_ENROLLMENT_KEY` (sensitive). It replaces the previous key.
3. **Redeploying.** Vercel applies a changed setting only to a new deployment, so the same code is rebuilt. About 2 minutes. The command then confirms the deployment accepts the new key.
4. **Registering this board.** The command reads the board's chip ID, then the service creates a device registration and a one-time grant that lasts one hour. It talks to the new deployment's own address, because right after a redeploy the domain can still reach the previous deployment and its old key.
5. **Installing the firmware.** `scripts/flash.py` checks it's the same board, erases what the board saved before (home Wi-Fi, claim and reset requests), then writes the firmware, the service address, the grant, the service's root certificate and a Wi-Fi setup slip.
6. **Getting the printer online.** The person plugs the printer into the board's left (printer) port, powers both, scans the Wi-Fi slip with a phone, joins the printed network and enters their home Wi-Fi. The command waits until the board registers, then the printer prints **Make this printer yours**. Scanning it and creating a passkey claims the printer.

The command then offers another board with the same key, without redeploying.

## When something fails

Every error states its cause and a fix. The common ones:

| Symptom | Cause and fix |
| --- | --- |
| Answered 404 when checking the key | The deployment runs code without printer enrollment. Merge the change that adds it, or use `--preview`. |
| The installer could not find the board | Use a data-capable USB-C cable on the UART port and connect only one board. |
| No Wi-Fi slip prints | Check printer power, paper and lid, and that its cable is in the board's left port. |
| The board never registers | The home network must be 2.4 GHz. Check the board's log: `uv run --with platformio==6.1.18 python -m platformio device monitor -p PORT -b 115200`. If the one-hour grant expired, run the command again. |
| Vercel refused a request | Run `pnpm exec vercel whoami` and confirm the account can manage the project's settings. |

## How it works

**What does the board store?** The service address, the service's root certificate, the one-time grant until the board uses it, a private key the board generates itself with its hardware random number generator, the setup hotspot name and password, and the setup slip. After Wi-Fi setup it also stores the home network. While the deployment is behind Vercel's login, it stores a bypass that lets it through.

**What ties a board to one deployment?** Every request the board signs includes the service address, and the service accepts only its own address. Its registration lives in that deployment's database. Moving a board to another deployment means running that deployment's `pnpm flash-printer`.

**Why does adding a board need a key?** Anyone can download this repository, firmware and installer, so something only the deployment's owner has must be checked when a board joins. Each printer also gets a monthly AI allowance on the owner's bill. The key only lets someone register a board. It cannot read data.

**What does running `pnpm flash-printer` again do?** It replaces the key. Boards already set up keep working, because they sign in with their own key. A board registered but not yet online can still come online until its grant expires.

**Is anything secret saved on this computer?** No. The key lives only in the command's memory and in Vercel. The root certificate written to a temporary folder is public, and the folder is deleted.

**Why does it redeploy?** Vercel applies a changed environment variable only to new deployments.

**Why not another approach?** Each was considered and rejected:

| Approach | Why not |
| --- | --- |
| A secret built into the firmware | The firmware is public. |
| One shared secret on every board | Anyone holding one board can read it from the chip and register unlimited boards. Revoking it breaks every board. |
| The first visitor to a new site becomes the owner | A stranger can get there first. |
| A setup link in the build log | Hard to find and unusual. |
| Signing in with Vercel to approve boards | Ties admission to one hosting company's accounts. |
| Pasting the production database URL | Gives a laptop full database access. |

**Three ways to start again.** Each ends with the printed Wi-Fi slip:

| Do this | What happens |
| --- | --- |
| Run `pnpm flash-printer` | A new registration for the board. Once it is back online, its earlier printer leaves its household. Then the claim slip prints. |
| Hold BOOT for 30 seconds while it runs | Starts over: forgets the Wi-Fi and the household. Back online, a new claim slip prints. Use this to give a printer away. |
| Hold BOOT for 5 seconds while it runs | Changes Wi-Fi only. The printer keeps its household. |

**Until launch:** production is behind Vercel's login, so the command gives each board a dedicated bypass named "Receipty printers until launch". At launch, set Deployment Protection to previews only and delete the bypasses. Then check that one board still prints. If Vercel rejects its old bypass, run `pnpm flash-printer` for it again.
