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

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000 for the setup page. Run `curl -fsS http://localhost:3000/api/health` to check the web process. This route reports the web service only. To test a production build, stop the dev server, then run `pnpm typecheck && pnpm build && pnpm start`. The scaffold runs locally without model credentials or a database.

## Verify device authentication locally

From the repo root with Node 24, pnpm and an OpenSSL CLI supporting `req -addext`, run:

```sh
pnpm install --frozen-lockfile
pnpm verify:device-auth
```

The command builds Next.js and runs two software printer identities against the production handlers over HTTPS on loopback. It starts a temporary PostgreSQL cluster, trusts a temporary certificate inside the test client, and removes the database and certificate when the run finishes. The test issues and revokes grants through the operator CLI using credentials for that temporary database. A passing run prints four PASS lines. The expiry checks advance the stored deadlines in the test database.

## Verify device authentication on a hosted deployment

From the repo root, run `pnpm verify:device-auth:hosted` after deploying the migrations. Set `PRINTSWARM_SERVICE_ORIGIN` to the canonical HTTPS origin and `DATABASE_URL_UNPOOLED` to that deployment’s database in the gitignored root `.env.local`. For a Vercel deployment with protection enabled, set `VERCEL_AUTOMATION_BYPASS_SECRET` there too. The Mac sends the bypass header to that origin and refuses redirects.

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

1. Set the hosted verification variables from the previous section. Run `pnpm bench:hosted-relay` on the Mac and keep it running. It binds HTTPS on the Mac’s LAN address and prints its Bonjour URL and a temporary public CA file. Each run creates a new CA. The relay forwards the health check and four device-auth routes to the configured origin, adds the deployment-protection header on the Mac, and logs timestamps, paths and HTTP statuses.
2. In a second terminal, set `PRINTSWARM_BENCH_RELAY_URL` to the printed URL and `NODE_EXTRA_CA_CERTS` to the printed CA file. Run `pnpm verify:device-auth:hosted`. The software printers connect to the Mac, sign the hosted origin, and complete the five-minute expiry and revocation checks against the hosted database.
3. Build a candidate with `uv run scripts/build_firmware.py --output dist/hosted-relay-candidate` (use a fresh output directory for each build). For the physical bench, save a fresh ten-minute grant in the relay’s private temporary directory. From the repo root run:

   ```sh
   GRANT_FILE="$(dirname "$NODE_EXTRA_CA_CERTS")/board-grant.json"
   (umask 077; cd apps/web && node --env-file=../../.env.local scripts/device-admin.ts grant > "$GRANT_FILE")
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
   (cd apps/web && node --env-file=../../.env.local scripts/device-admin.ts revoke "$DEVICE_ID")
   ```

   Stop the relay with Ctrl-C to close the port and remove its TLS files. A future relay run requires reprovisioning the board with the new CA.

## Customize firmware or prepare a release

| Scenario | Command or procedure |
| --- | --- |
| Build your modified source | `uv run scripts/build_firmware.py --output dist/my-firmware` |
| Validate a custom build | `uv run scripts/flash.py --bundle dist/my-firmware --verify-only` |
| Install the custom build | `uv run scripts/flash.py --bundle dist/my-firmware --port PORT`. Add service arguments for a connected device. |
| Prepare the next maintainer release | Bump the integer OTA release in `env:printswarm-s3`, then build once into a **new** directory, e.g. `uv run scripts/build_firmware.py --output firmware/releases/v0.2`. Validate and physically test those files with `--bundle`. Advance the default bundle path in `scripts/firmware_bundle.py`, commit the files and record the test evidence before tagging. |
| Test OTA | Use the candidate bundle's `firmware.bin` with the stub's `--ota-image` and matching `--ota-version`. Test on a service-provisioned board running an earlier compatible release. Confirm the new partition boots and prints. [OTA bench procedure](bench.md#6-test-the-direct-printer-cable-and-ota) |

Keep custom build output in ignored `dist/`. The packaging command requires a new output directory so an accidental rebuild cannot replace a tested release. SHA-256 detects missing or changed release files relative to the checked-in manifest. Release authenticity relies on obtaining the repository from a trusted source.
