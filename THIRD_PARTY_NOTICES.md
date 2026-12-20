# Third-Party Notices

Receipty's own source code is licensed under the [MIT License](LICENSE). This repository also redistributes the third-party binary assets listed below, each under its respective license.

## Prebuilt ESP32-S3 Firmware (`firmware/releases/v0.5/*.bin`)

The checked-in firmware binaries are built from `firmware/` using PlatformIO (`espressif32@6.12.0`) and incorporate the following third-party components:

- **Arduino core for the ESP32 (`espressif/arduino-esp32`)** — Copyright (c) Espressif Systems, licensed under the **GNU Lesser General Public License v2.1 or later (LGPL-2.1-or-later)**. Full license text: [LICENSES/LGPL-2.1.txt](LICENSES/LGPL-2.1.txt). All Receipty firmware source code (`firmware/src/`), configuration (`firmware/platformio.ini`), and build scripts (`scripts/build_firmware.py`) are published in this repository under MIT so you may modify or relink `arduino-esp32` and rebuild `firmware.bin` at any time.
- **ESP-IDF 4.4.7 & Mbed TLS** — Copyright (c) Espressif Systems and The Mbed TLS Contributors, licensed under the **Apache License 2.0**. Full license text: [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt). Also incorporates FreeRTOS and cJSON (MIT), lwIP (BSD-3-Clause), GCC runtime libraries (GPL-3.0 with GCC Runtime Library Exception 3.1), and Espressif RF/Wi-Fi binary libraries redistributed for Espressif SoCs.
- **Mozilla NSS Root CA Bundle** (embedded via ESP-IDF `esp_crt_bundle`) — licensed under the **Mozilla Public License 2.0 (MPL-2.0)** (<https://www.mozilla.org/en-US/MPL/2.0/>).

## MediaPipe Face Landmarker Model (`apps/web/public/booth/face_landmarker.task`)

- **Google MediaPipe Face Landmarker** — Copyright (c) Google LLC, licensed under the **Apache License 2.0**. Full license text: [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt).

## Receipt Fonts (`apps/web/lib/print/fonts/`)

- **IBM Plex Mono** (`IBMPlexMono-Regular.woff`, `IBMPlexMono-SemiBold.woff`) — Copyright (c) 2017 IBM Corp., licensed under the **SIL Open Font License 1.1 (OFL-1.1)**. Full license text: [apps/web/lib/print/fonts/LICENSE.txt](apps/web/lib/print/fonts/LICENSE.txt).
- **Noto Emoji** (`NotoEmoji-SemiBold.woff2`, static `wght=600` instance built from upstream Google Fonts `ofl/notoemoji/NotoEmoji[wght].ttf`) — Copyright (c) Google LLC, licensed under the **SIL Open Font License 1.1 (OFL-1.1)**. Full license text: [apps/web/lib/print/fonts/LICENSE-NotoEmoji.txt](apps/web/lib/print/fonts/LICENSE-NotoEmoji.txt).
