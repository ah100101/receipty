"""The offline Wi-Fi setup slip a newly installed board prints before it has a network."""
import struct

import qrcode


def welcome_receipt(network, password):
    qr = qrcode.QRCode(box_size=1, border=4)
    qr.add_data(f"WIFI:T:WPA;S:{network};P:{password};;")
    qr.make(fit=True)
    matrix = qr.get_matrix()
    scale = 8
    # One input module occupies exactly one byte (eight dots) horizontally.
    pixels = b"".join(bytes(255 if black else 0 for black in row) * scale for row in matrix)
    raster = b"\x1dv0\x00" + struct.pack("<HH", len(matrix), len(matrix) * scale) + pixels
    return (b"\x1b@RECEIPTY WI-FI SETUP\n\n1. Scan to join the setup network.\n"
            + raster + f"\nNetwork: {network}\nPassword: {password}\n".encode()
            + b"\n2. Open the Wi-Fi setup page.\nIf it does not open, visit\nhttp://192.168.4.1\n"
              b"\n3. Enter your 2.4 GHz Wi-Fi name and password.\n"
              b"Look for the Connected to Wi-Fi receipt.\n"
              b"\nWhile it is on, hold BOOT, then release:\n5 seconds to change Wi-Fi\n30 seconds to start over\n"
              b"\n\n\n\n\n\x1dV\x00")
