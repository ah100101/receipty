# Printswarm

Printswarm connects a USB receipt printer to home Wi-Fi through an ESP32-S3. The printer itself guides first-time setup, even before the board has internet access.

For first-time installation, development, custom builds and release packaging, follow the [commands by scenario](docs/workflows.md).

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

Use the current checkout of main for the prebuilt installer. The historical v0.1 Git tag uses the original source-building installer. The first run downloads the pinned Python flashing tools via uv. The standard install verifies and writes the checked-in v0.1 images, and generates a private setup slip for the connected board. Connect one board by UART, or pass `--port PORT` to select one. This installs the local-only firmware profile. A person with a new board should back up any existing firmware or filesystem they want to keep. The installer rewrites the bootloader, partition table, boot selection, app0 and a 64 KiB provisioning partition. The latter occupies the beginning of the spike layout's former SPIFFS area. On Printswarm's layout, a reflash retains the previously saved household network.

The firmware application is shared across devices. The installer reads the chip MAC, generates the setup password and pre-renders the matching paper instructions. Each board gets its own provisioning data. A Wi-Fi reset removes the saved home network and preserves that provisioning data.

## Go from a box of parts to a receipt

1. Load paper, close the lid and power on the printer. Plug the printer cable into the bridge's **left / printer** port, then power its **right / power** port. A board without saved home Wi-Fi prints an instruction slip.
2. Scan the QR with the phone camera and join the printed network. If the form does not open automatically, stay on that network and open `http://192.168.4.1`. The slip includes the setup network name and password for manual entry.
3. Enter the home Wi-Fi name and password. After a wrong password, wait about 25 seconds for the form to return, then try again. On success, the board saves the network and prints **Connected to Wi-Fi** locally.
4. Power-cycle the board. With home Wi-Fi available it reconnects quietly.
5. To start over, hold **BOOT** for at least five seconds **while the board is running**, then release. The board forgets the household Wi-Fi, restarts and prints its setup slip again. Repeat from step 2. A short press leaves the network in place.

## Run a print service

For remote jobs, flash with your service URL, CA certificate and per-device bearer secret. Set `PRINTSWARM_DEVICE_SECRET` in the environment and use the same secret on the service. The device ID is the chip's station MAC as uppercase colon-separated hex. The installer prints it. These credentials live in the device's provisioning partition, so the shared application image contains no household or service secrets.

```sh
uv run scripts/flash.py --service-url "$HTTPS_URL" --ca-pem "$ROOT_PEM"
```

The Python stub serves one authenticated fixed job over a temporary HTTPS tunnel. Its startup command and the device poll, fetch and acknowledgment sequence are in the [bench guide](docs/bench.md). For OTA, publish the **printswarm-s3** application image built for this partition layout with a newer release number. The earlier spike images use a different provisioning scheme.

## Repository scope

The Next.js app in `apps/web` serves the setup page, health check, and device enrollment, session and poll routes. Run `pnpm verify:device-auth` to exercise the service locally with two software printers. The current hardware bench firmware uses the separate API in `stub/`. [Local auth workflow](docs/workflows.md#verify-device-authentication-locally) The planned household dashboard, authenticated queue and Eve agent belong to the same Next.js application. The ESP32 installation and local setup work independently of the web app. [Bench evidence](docs/bench.md) · [Friction log](FRICTION.md)

To run the signed device enrollment and empty-poll test with a real ESP32 and your Mac, follow the [LAN hardware bench procedure](docs/workflows.md#test-one-esp32-against-a-mac-on-the-lan).

The proposed hosted security model and build order are in the [device and household access design](docs/hosted-access.md) and the [implementation sequence and unattended test plan](docs/implementation-sequence.md).
