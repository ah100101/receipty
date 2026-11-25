# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["esptool==5.6.0", "esp-idf-nvs-partition-gen==0.3.0", "qrcode==8.2", "python-dotenv==1.2.1"]
# ///
"""Install Printswarm on an 8 MB ESP32-S3 USB-host board over its UART port."""
import argparse
import csv
import json
import re
import os
import secrets
import ssl
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import esptool
from dotenv import dotenv_values
from firmware_bundle import SHIPPED, read_bundle
from serial.tools import list_ports

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "stub"))
from configure_setup import welcome_receipt


def provision(directory, mac, service, size):
    ssid = "Printswarm-" + mac.replace(":", "")[-6:]
    password = secrets.token_hex(8)
    receipt = directory / "welcome.bin"
    receipt.write_bytes(welcome_receipt(ssid, password, local_confirmation=True))
    inputs = directory / "device.csv"
    with inputs.open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerows([["key", "type", "encoding", "value"], ["device", "namespace", "", ""],
                          ["hotspot", "data", "string", ssid], ["hotspot_key", "data", "string", password],
                          ["welcome", "file", "binary", receipt]])
        if service:
            url, ca, fields = service
            writer.writerows([["url", "data", "string", url], ["ca", "file", "string", ca],
                              *[[key, "data", "string", value] for key, value in fields.items()]])
    image = directory / "factory.bin"
    subprocess.run([sys.executable, "-m", "esp_idf_nvs_partition_gen", "generate",
                    str(inputs), str(image), hex(size)], check=True, cwd=directory)
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, default=SHIPPED, help="prebuilt firmware directory")
    parser.add_argument("--verify-only", action="store_true", help="check the bundle without accessing a serial port")
    parser.add_argument("--port", help="UART serial port (auto-selects a single attached USB serial port)")
    parser.add_argument("--service-url", help="HTTPS origin of your print service; omit for local-only setup")
    parser.add_argument("--ca-pem", type=Path, help="trusted service CA; set PRINTSWARM_DEVICE_SECRET for this board")
    parser.add_argument("--enrollment-file", type=Path, help="private JSON from device-admin grant")
    parser.add_argument("--bench-relay-url", help="LAN HTTPS transport for a signed-auth bench; --service-url remains the signed origin")
    parser.add_argument("--test-flash", metavar="HTTPS_ORIGIN",
                        help="provision a dedicated Vercel bypass for this protected test deployment")
    args = parser.parse_args()
    if args.test_flash is not None:
        target = urlsplit(args.test_flash)
        if (target.scheme != "https" or not target.hostname or target.username is not None
                or target.password is not None or target.query or target.fragment or target.path not in ("", "/")):
            parser.error("--test-flash requires a protected HTTPS deployment origin")
        if args.bench_relay_url or not args.enrollment_file:
            parser.error("--test-flash requires direct signed enrollment. Use --enrollment-file and omit --bench-relay-url")
        if not args.service_url:
            args.service_url = args.test_flash
    if args.bench_relay_url and not args.enrollment_file:
        parser.error("--bench-relay-url requires signed device enrollment")
    service = None
    if args.service_url or args.ca_pem or args.enrollment_file:
        url = urlsplit(args.service_url or "")
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment or not args.ca_pem:
            parser.error("Provide --service-url https://HOST and --ca-pem FILE together")
        if args.enrollment_file:
            manifest = json.loads((args.bundle / "manifest.json").read_text())
            if manifest.get("deviceAuth") != "p256-v1":
                parser.error("Choose a firmware bundle with p256-v1 device authentication")
            if url.path not in ("", "/"):
                parser.error("Use the HTTPS origin without a path for device enrollment")
            enrollment = json.loads(args.enrollment_file.read_text())
            device_id = enrollment.get("deviceId", "")
            grant = enrollment.get("grant", "")
            if not re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", device_id) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", grant):
                parser.error("Invalid device ID or grant in enrollment file")
            fields = {"device_id": device_id, "grant": grant}
            if args.test_flash:
                if not manifest.get("benchBypass"):
                    parser.error("Choose a firmware bundle with persisted test-bypass support")
                variable = "PRINTSWARM_BENCH_BYPASS_SECRET"
                bypass = os.environ.get(variable)
                if bypass is None:
                    bypass = dotenv_values(ROOT / ".env.local", interpolate=False).get(variable)
                if not bypass or not re.fullmatch(r"[A-Za-z0-9]{32}", bypass):
                    parser.error(f"Set {variable} to the dedicated 32-character Vercel automation bypass")
                fields["bench_url"] = args.test_flash.rstrip("/")
                fields["bench_bypass"] = bypass
            if args.bench_relay_url:
                relay = urlsplit(args.bench_relay_url)
                if (relay.scheme != "https" or not relay.hostname or relay.username or relay.password
                        or relay.query or relay.fragment or relay.path not in ("", "/")):
                    parser.error("Use an HTTPS origin without a path for --bench-relay-url")
                if not manifest.get("benchRelay"):
                    parser.error("Choose a newly built firmware bundle with bench relay support")
                fields["relay_url"] = args.bench_relay_url.rstrip("/")
        else:
            token = os.environ.get("PRINTSWARM_DEVICE_SECRET", "")
            if not token or any(ord(ch) < 33 or ord(ch) > 126 for ch in token):
                parser.error("Set PRINTSWARM_DEVICE_SECRET for legacy bearer authentication")
            fields = {"token": token}
        ca = args.ca_pem.resolve()
        ssl.create_default_context(cafile=str(ca))
        service = (args.service_url.rstrip("/"), ca, fields)
    images, (offset, size) = read_bundle(args.bundle)
    if args.verify_only:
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
        if flash_size != "8MB":
            raise ValueError(f"This hardware profile requires 8 MB flash, found {flash_size}")
        mac = ":".join(f"{byte:02X}" for byte in chip.read_mac())
        print(f"Installing Printswarm on {mac} via {port}", flush=True)
        with tempfile.TemporaryDirectory(prefix="printswarm-flash-") as scratch:
            images[offset] = provision(Path(scratch), mac, service, size)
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
