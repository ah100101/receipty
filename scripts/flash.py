# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["esptool==5.6.0", "esp-idf-nvs-partition-gen==0.3.0", "platformio==6.1.18", "qrcode==8.2"]
# ///
"""Install Printswarm on an 8 MB ESP32-S3 USB-host board over its UART port."""
import argparse
import csv
import json
import os
import secrets
import ssl
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import esptool
from serial.tools import list_ports

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "stub"))
from configure_setup import welcome_receipt


def build_images():
    command = [sys.executable, "-m", "platformio", "run", "-d", str(ROOT / "firmware"), "-e", "printswarm-s3"]
    subprocess.run(command, check=True)
    output = subprocess.check_output([*command, "-t", "idedata"], text=True)
    metadata = next(json.loads(line) for line in output.splitlines() if line.startswith("{"))
    images = {int(image["offset"], 0): Path(image["path"]) for image in metadata["extra"]["flash_images"]}
    images[int(metadata["extra"]["application_offset"], 0)] = Path(metadata["prog_path"]).with_suffix(".bin")
    partitions = {}
    table = images[0x8000].read_bytes()
    for offset in range(0, len(table), 32):
        magic, _, _, address, size, label, _ = struct.unpack_from("<HBBII16sI", table, offset)
        if magic != 0x50AA:
            break
        partitions[label.rstrip(b"\0").decode()] = (address, size)
    for name, address in [("nvs", 0x9000), ("app0", 0x10000), ("app1", 0x340000), ("provision", 0x670000)]:
        if partitions[name][0] != address:
            raise ValueError(f"Unexpected {name} partition offset")
    if images[0x10000].stat().st_size > min(partitions[name][1] for name in ("app0", "app1")):
        raise ValueError("Application exceeds OTA slot size")
    return images, partitions["provision"]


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
            url, ca, token = service
            writer.writerows([["url", "data", "string", url], ["ca", "file", "string", ca],
                              ["token", "data", "string", token]])
    image = directory / "factory.bin"
    subprocess.run([sys.executable, "-m", "esp_idf_nvs_partition_gen", "generate",
                    str(inputs), str(image), hex(size)], check=True, cwd=directory)
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", help="UART serial port (auto-selects a single attached USB serial port)")
    parser.add_argument("--service-url", help="HTTPS origin of your print service; omit for local-only setup")
    parser.add_argument("--ca-pem", type=Path, help="trusted service CA; set PRINTSWARM_DEVICE_SECRET for this board")
    args = parser.parse_args()
    service = None
    if args.service_url or args.ca_pem:
        url = urlsplit(args.service_url or "")
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment or not args.ca_pem:
            parser.error("Provide --service-url https://HOST and --ca-pem FILE together")
        token = os.environ.get("PRINTSWARM_DEVICE_SECRET", "")
        if not token or any(ord(ch) < 33 or ord(ch) > 126 for ch in token):
            parser.error("Set PRINTSWARM_DEVICE_SECRET to this device's printable bearer token")
        ca = args.ca_pem.resolve()
        ssl.create_default_context(cafile=str(ca))
        service = (args.service_url.rstrip("/"), ca, token)
    port = args.port
    if not port:
        ports = [entry.device for entry in list_ports.comports() if entry.vid is not None]
        if len(ports) != 1:
            parser.error("Specify --port. USB serial ports found: " + (", ".join(ports) or "none"))
        port = ports[0]

    images, (offset, size) = build_images()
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
