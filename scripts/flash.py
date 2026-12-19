# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["esptool==5.6.0", "esp-idf-nvs-partition-gen==0.3.0", "qrcode==8.2"]
# ///
"""Install Receipty on an 8 MB or 16 MB ESP32-S3 USB-host board over its UART port.

A standard install starts the board over: it erases what the board saved for its household (the home Wi-Fi and
its claim and reset requests), so the board prints its Wi-Fi setup receipt and, once online, a claim receipt.

With --upgrade-app-only, only boot_app0.bin and firmware.bin are flashed (leaving nvs home Wi-Fi and the
provision P-256 identity intact) after verifying the on-chip partition table matches the 8 MB Receipty layout.
"""
import argparse
import base64
import csv
import json
import os
import re
import secrets
import ssl
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import esptool
from firmware_bundle import SHIPPED, read_bundle, verify_partition_table
from serial.tools import list_ports

from welcome_receipt import welcome_receipt

P256_SEC1_HEADER = b"\x30\x77\x02\x01\x01\x04\x20"
P256_OID_DER = b"\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07"
P256_SEC1_DER_LENGTH = 121


def decode_p256_sec1_der(encoded):
    if not isinstance(encoded, str) or not re.fullmatch(r"[A-Za-z0-9_-]{160,164}", encoded):
        return None
    try:
        raw = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
    except ValueError:
        return None
    if len(raw) != P256_SEC1_DER_LENGTH or not raw.startswith(P256_SEC1_HEADER) or P256_OID_DER not in raw:
        return None
    return raw


def write_private_file(path, data):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as file:
        file.write(data)


def provision(directory, mac, service, size):
    ssid = "Receipty-" + mac.replace(":", "")[-6:]
    password = secrets.token_hex(8)
    receipt = directory / "welcome.bin"
    receipt.write_bytes(welcome_receipt(ssid, password))
    inputs = directory / "device.csv"
    with inputs.open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerows([["key", "type", "encoding", "value"], ["device", "namespace", "", ""],
                          ["hotspot", "data", "string", ssid], ["hotspot_key", "data", "string", password],
                          ["welcome", "file", "binary", receipt]])
        if service:
            url, ca, fields, signing_key_der = service
            rows = [["url", "data", "string", url], *[[key, "data", "string", value] for key, value in fields.items()]]
            if ca is not None:
                rows.insert(1, ["ca", "file", "string", ca])
            if signing_key_der is not None:
                signing_key_file = directory / "signing_key.der"
                write_private_file(signing_key_file, signing_key_der)
                rows.append(["signing_key", "file", "binary", signing_key_file])
            writer.writerows(rows)
    image = directory / "factory.bin"
    subprocess.run([sys.executable, "-m", "esp_idf_nvs_partition_gen", "generate",
                    str(inputs), str(image), hex(size)], check=True, cwd=directory)
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, default=SHIPPED, help="prebuilt firmware directory")
    parser.add_argument("--verify-only", action="store_true", help="check the bundle without accessing a serial port")
    parser.add_argument("--upgrade-app-only", action="store_true",
                        help="flash only boot_app0.bin and firmware.bin, preserving Wi-Fi (nvs) and device key (provision)")
    parser.add_argument("--port", help="UART serial port (auto-selects a single attached USB serial port)")
    parser.add_argument("--service-url", help="HTTPS origin of your print service; omit for local-only setup")
    parser.add_argument("--ca-pem", type=Path, help="optional custom/self-signed CA PEM (omit to use built-in root CA bundle)")
    parser.add_argument("--enrollment-file", type=Path, help="private JSON with the board's deviceId and signingKey or grant")
    parser.add_argument("--test-flash", metavar="HTTPS_ORIGIN",
                        help="provision a dedicated Vercel bypass for this protected test deployment")
    parser.add_argument("--print-chip-id", action="store_true", help="print the attached board's chip ID and install nothing")
    parser.add_argument("--expect-chip-id", help="refuse to install unless the attached board has this chip ID")
    args = parser.parse_args()
    # `pnpm flash-printer` passes the board's provisioning material via environment; temporary files live only in scratch.
    enrollment_json = os.environ.get("RECEIPTY_PRINTER_ENROLLMENT")
    if enrollment_json and args.enrollment_file:
        parser.error("Use either --enrollment-file or RECEIPTY_PRINTER_ENROLLMENT, not both")
    if args.enrollment_file:
        enrollment_json = args.enrollment_file.read_text()

    if args.upgrade_app_only:
        if any([args.service_url, args.ca_pem, enrollment_json, args.test_flash, args.print_chip_id]):
            parser.error("--upgrade-app-only cannot be combined with provisioning flags or enrollment data")

    if args.test_flash is not None:
        target = urlsplit(args.test_flash)
        if (target.scheme != "https" or not target.hostname or target.username is not None
                or target.password is not None or target.query or target.fragment or target.path not in ("", "/")):
            parser.error("--test-flash requires a protected HTTPS deployment origin")
        if not enrollment_json:
            parser.error("--test-flash requires enrollment data (--enrollment-file or RECEIPTY_PRINTER_ENROLLMENT)")
        if not args.service_url:
            args.service_url = args.test_flash
    service = None
    if args.service_url or args.ca_pem or enrollment_json:
        url = urlsplit(args.service_url or "")
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
            parser.error("Provide --service-url https://HOST (without a path)")
        if not enrollment_json:
            parser.error("Provide the board's enrollment with --service-url. Run pnpm flash-printer, which creates it")
        manifest = json.loads((args.bundle / "manifest.json").read_text())
        if manifest.get("deviceAuth") != "p256-v1":
            parser.error("Choose a firmware bundle with p256-v1 device authentication")
        if not args.ca_pem and not manifest.get("crtBundle"):
            parser.error("This firmware bundle requires --ca-pem FILE")
        if url.path not in ("", "/"):
            parser.error("Use the HTTPS origin without a path for device enrollment")
        enrollment = json.loads(enrollment_json)
        device_id = enrollment.get("deviceId", "")
        grant = enrollment.get("grant")
        signing_key = enrollment.get("signingKey")
        if not isinstance(device_id, str) or not re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", device_id):
            parser.error("Invalid device ID in enrollment data")
        if (grant is not None) == (signing_key is not None):
            parser.error("Enrollment data must provide exactly one of signingKey or grant")
        fields = {"device_id": device_id}
        signing_key_der = None
        if signing_key is not None:
            signing_key_der = decode_p256_sec1_der(signing_key)
            if signing_key_der is None:
                parser.error("Invalid P-256 SEC1 DER signingKey in enrollment data")
        else:
            if not isinstance(grant, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", grant):
                parser.error("Invalid grant in enrollment data")
            fields["grant"] = grant
        if args.test_flash:
            if not manifest.get("benchBypass"):
                parser.error("Choose a firmware bundle with persisted test-bypass support")
            variable = "RECEIPTY_BENCH_BYPASS_SECRET"
            bypass = os.environ.get(variable)
            if not bypass or not re.fullmatch(r"[A-Za-z0-9]{32}", bypass):
                parser.error(f"Set {variable} in this shell to the dedicated 32-character Vercel automation bypass")
            fields["bench_url"] = args.test_flash.rstrip("/")
            fields["bench_bypass"] = bypass
        ca = None
        if args.ca_pem:
            ca = args.ca_pem.resolve()
            ssl.create_default_context(cafile=str(ca))
        service = (args.service_url.rstrip("/"), ca, fields, signing_key_der)
    images, partitions = read_bundle(args.bundle)
    if args.verify_only:
        welcome_receipt("Receipty-A1B2C3", "a1b2c3d4e5f67890")
        welcome_receipt("A" * 32, "B" * 64)
        print(f"Verified firmware bundle: {args.bundle}")
        return
    port = args.port
    if not port:
        ports = [entry.device for entry in list_ports.comports() if entry.vid is not None]
        if len(ports) != 1:
            parser.error("Specify --port. USB serial ports found: " + (", ".join(ports) or "none"))
        port = ports[0]

    chip = esptool.detect_chip(port=port)
    try:
        if chip.CHIP_NAME != "ESP32-S3":
            raise ValueError(f"Expected ESP32-S3, found {chip.CHIP_NAME}")
        chip = esptool.run_stub(chip)
        esptool.attach_flash(chip)
        flash_size = esptool.detect_flash_size(chip)
        if flash_size not in ("8MB", "16MB"):
            raise ValueError(f"This hardware profile requires 8 MB or 16 MB flash, found {flash_size}")
        mac = ":".join(f"{byte:02X}" for byte in chip.read_mac())
        if args.print_chip_id:
            print(f"Chip ID {mac}", flush=True)
            return
        if args.expect_chip_id and args.expect_chip_id != mac:
            raise ValueError(f"Expected the board {args.expect_chip_id}, found {mac}. Connect the board you registered")

        if args.upgrade_app_only:
            print(f"Checking on-chip partition table for {mac} via {port}", flush=True)
            on_chip_table = chip.read_flash(0x8000, 0x1000)
            verify_partition_table(on_chip_table)
            print(f"Upgrading app only on {mac} (preserving Wi-Fi and device identity)", flush=True)
            chip.change_baud(460800)
            esptool.write_flash(
                chip,
                [(0xE000, str(images[0xE000])), (0x10000, str(images[0x10000]))],
                flash_size="8MB",
            )
            print(f"Upgraded firmware on {mac} without erasing Wi-Fi or device identity.")
            return

        print(f"Installing Receipty on {mac} via {port}", flush=True)
        with tempfile.TemporaryDirectory(prefix="receipty-flash-") as scratch:
            household_offset, household_size = partitions["nvs"]
            erased_household = Path(scratch) / "household.bin"
            erased_household.write_bytes(b"\xff" * household_size)
            images[household_offset] = erased_household
            provision_offset, provision_size = partitions["provision"]
            images[provision_offset] = provision(Path(scratch), mac, service, provision_size)
            chip.change_baud(460800)
            esptool.write_flash(chip, [(address, str(path)) for address, path in sorted(images.items())],
                                flash_size="8MB")
        print(f"Verified firmware and factory data for {mac}.")
    finally:
        try:
            esptool.reset_chip(chip)
        finally:
            chip._port.close()


if __name__ == "__main__":
    main()
