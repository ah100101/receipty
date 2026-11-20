"""Prepare a device's offline welcome receipt and HTTPS settings."""
import argparse
import os
import re
import secrets
import struct
from pathlib import Path
from urllib.parse import urlsplit

import qrcode

from configure_bench import write_header


def welcome_receipt(network, password, local_confirmation=False):
    qr = qrcode.QRCode(box_size=1, border=4)
    qr.add_data(f"WIFI:T:WPA;S:{network};P:{password};;")
    qr.make(fit=True)
    matrix = qr.get_matrix()
    scale = 8
    # One input module occupies exactly one byte (eight dots) horizontally.
    pixels = b"".join(bytes(255 if black else 0 for black in row) * scale for row in matrix)
    raster = b"\x1dv0\x00" + struct.pack("<HH", len(matrix), len(matrix) * scale) + pixels
    return (b"\x1b@PRINTSWARM WI-FI SETUP\n\n1. Scan to join the setup network.\n"
            + raster + f"\nNetwork: {network}\nPassword: {password}\n".encode()
            + b"\n2. Open the Wi-Fi setup page.\nIf it does not open, visit\nhttp://192.168.4.1\n"
              b"\n3. Enter your 2.4 GHz Wi-Fi name and password.\n"
            + (b"Look for the Connected to Wi-Fi receipt.\n"
               b"To start over while powered on, hold BOOT\nfor 5 seconds, then release.\n"
               if local_confirmation else b"") + b"\n\n\n\n\n\x1dV\x00")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("ca_pem", type=Path)
    parser.add_argument("device_mac")
    args = parser.parse_args()
    if not re.fullmatch(r"(?:[\da-fA-F]{2}:){5}[\da-fA-F]{2}", args.device_mac):
        parser.error("Expected a colon-separated device MAC")
    if urlsplit(args.url).scheme != "https" or not urlsplit(args.url).hostname:
        parser.error("Expected an HTTPS URL")
    cert = args.ca_pem.read_text()
    secret = os.environ["PRINTSWARM_DEVICE_SECRET"]
    if not secret or "-----BEGIN CERTIFICATE-----" not in cert:
        parser.error("Expected a PEM certificate and a nonempty device secret")
    network = "Printswarm-" + args.device_mac.replace(":", "")[-6:].upper()
    password = secrets.token_hex(8)
    write_header("setup_config.h", dict(serviceUrl=args.url.rstrip("/"), trustedRoot=cert,
                 deviceSecret=secret, setupNetwork=network, setupPassword=password,
                 welcomeReceipt=welcome_receipt(network, password)))
