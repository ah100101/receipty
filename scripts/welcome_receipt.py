"""The offline onboarding manual and Wi-Fi setup slip a newly installed board prints before it has a network."""
import math
import struct

import qrcode

PAPER_WIDTH = 576
COLUMNS = 48
MAX_RECEIPT_BYTES = 24576

APP_MARK_TILE = [
    "11111111111",
    "11111111111",
    "11000000011",
    "11011111011",
    "11000000011",
    "11011100011",
    "11000000011",
    "11000000011",
    "11010101011",
    "11111111111",
    "11111111111",
]

FONT_5X7 = {
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
}


def escape_wifi_qr(value):
    for ch in ("\\", ";", ",", '"', ":"):
        value = value.replace(ch, "\\" + ch)
    return value


def assert_printable_ascii(value, label):
    if not value or any(ord(ch) < 32 or ord(ch) > 126 for ch in value):
        raise ValueError(f"{label} must contain only printable ASCII characters")


def centered_line(text):
    return text.center(COLUMNS).rstrip()


def pack_trimmed_raster(grid, right_dot):
    stride = math.ceil(right_dot / 8)
    height = len(grid)
    buf = bytearray(stride * height)
    for y, row in enumerate(grid):
        row_off = y * stride
        for x in range(right_dot):
            if row[x]:
                buf[row_off + (x >> 3)] |= 128 >> (x & 7)
    return b"\x1dv0\x00" + struct.pack("<HH", stride, height) + bytes(buf)


def centered_raster(bit_rows, scale):
    width_dots = len(bit_rows[0]) * scale
    height_dots = len(bit_rows) * scale
    left = (PAPER_WIDTH - width_dots) // 2
    stride = math.ceil((left + width_dots) / 8)
    buf = bytearray(stride * height_dots)
    for y, row in enumerate(bit_rows):
        for x, bit in enumerate(row):
            if not bit:
                continue
            for dy in range(scale):
                row_off = (y * scale + dy) * stride
                for dx in range(scale):
                    dot = left + x * scale + dx
                    buf[row_off + (dot >> 3)] |= 128 >> (dot & 7)
    return b"\x1dv0\x00" + struct.pack("<HH", stride, height_dots) + bytes(buf)


def esp32_boot_diagram():
    height = 136
    grid = [[False] * PAPER_WIDTH for _ in range(height)]

    def fill(x0, y0, x1, y1, val=True):
        for y in range(max(0, y0), min(height, y1)):
            for x in range(max(0, x0), min(PAPER_WIDTH, x1)):
                grid[y][x] = val

    def rect(x0, y0, x1, y1, thickness=2):
        fill(x0, y0, x1, y0 + thickness)
        fill(x0, y1 - thickness, x1, y1)
        fill(x0, y0, x0 + thickness, y1)
        fill(x1 - thickness, y0, x1, y1)

    def draw_text(text, x, y, scale=2, val=True):
        cursor_x = x
        for ch in text:
            glyph = FONT_5X7.get(ch, FONT_5X7[" "])
            for gy, row in enumerate(glyph):
                for gx, bit in enumerate(row):
                    if bit == "1":
                        fill(cursor_x + gx * scale, y + gy * scale, cursor_x + (gx + 1) * scale, y + (gy + 1) * scale, val)
            cursor_x += 6 * scale

    bx0, by0, bx1, by1 = 196, 4, 380, 104
    rect(bx0, by0, bx1, by1, thickness=3)

    for py in range(by0 + 10, by1 - 8, 9):
        fill(bx0 + 7, py, bx0 + 11, py + 4)
        fill(bx1 - 11, py, bx1 - 7, py + 4)

    rect(bx0 + 24, by0 + 10, bx1 - 24, by0 + 48, thickness=2)
    draw_text("ESP32-S3", bx0 + 42, by0 + 22, scale=2)

    rect(bx0 + 36, by0 + 60, bx0 + 58, by0 + 80, thickness=2)
    draw_text("RST", bx0 + 38, by0 + 84, scale=1)

    boot_x0, boot_y0, boot_x1, boot_y1 = bx1 - 58, by0 + 58, bx1 - 34, by0 + 82
    fill(boot_x0, boot_y0, boot_x1, boot_y1, True)
    fill(boot_x0 + 7, boot_y0 + 7, boot_x1 - 7, boot_y1 - 7, False)

    arrow_y = (boot_y0 + boot_y1) // 2
    fill(boot_x1 + 8, arrow_y - 1, bx1 + 26, arrow_y + 2)
    for step in range(7):
        fill(boot_x1 + 8 + step, arrow_y - step, boot_x1 + 10 + step, arrow_y + step + 1)
    fill(bx1 + 30, arrow_y - 13, bx1 + 102, arrow_y + 13, True)
    draw_text("BOOT", bx1 + 43, arrow_y - 7, scale=2, val=False)

    rect(bx0 + 30, by1 - 2, bx0 + 74, by1 + 10, thickness=3)
    rect(bx1 - 74, by1 - 2, bx1 - 30, by1 + 10, thickness=3)

    draw_text("PRINTER", bx0 - 12, by1 + 16, scale=2)
    draw_text("POWER", bx1 - 60, by1 + 16, scale=2)

    return pack_trimmed_raster(grid, bx1 + 104)


def welcome_receipt(network, password):
    assert_printable_ascii(network, "network")
    assert_printable_ascii(password, "password")

    mark_bits = [[ch == "1" for ch in row] for row in APP_MARK_TILE]
    mark_raster = centered_raster(mark_bits, 6)

    # Border=0 because horizontal centering and blank lines already provide a >4-module white quiet zone.
    qr = qrcode.QRCode(box_size=1, border=0)
    qr.add_data(f"WIFI:T:WPA;S:{escape_wifi_qr(network)};P:{escape_wifi_qr(password)};;")
    qr.make(fit=True)
    matrix = qr.get_matrix()
    scale = max(4, min(6, 216 // len(matrix)))
    qr_raster = centered_raster(matrix, scale)

    diagram_raster = esp32_boot_diagram()
    title = centered_line("Welcome to Receipty")
    subtitle = centered_line("Your personal paper agent.")
    rule = "  " + ("-" * (COLUMNS - 4))

    receipt = (
        b"\x1b@\n"
        + mark_raster
        + (
            f"\n{title}\n"
            f"{subtitle}\n"
            f"{rule}\n\n"
            f"  Receipty is a personal paper agent for your\n"
            f"  home. Once connected, you can:\n\n"
            f"  - Chat & research: ask questions, run ideas\n"
            f"    by your agent, or schedule daily slips.\n"
            f"  - To-do & notes: keep live lists and notes,\n"
            f"    then print them anytime.\n"
            f"  - Camera & Photo Booth: print photos or\n"
            f"    3-shot strips with AI captions.\n"
            f"  - Connect with friends: trade slips with\n"
            f"    other personal paper agents in groups.\n\n"
            f"  Private by default. What you chat, list, and\n"
            f"  print stays private to you and the people\n"
            f"  you share this printer with. Invite only.\n\n"
            f"{rule}\n\n"
            f"  Get online\n\n"
            f"  1. Scan to join your printer's setup Wi-Fi:\n\n"
        ).encode("ascii")
        + qr_raster
        + (
            f"\n\n     Network   {network}\n"
            f"     Password  {password}\n\n"
            f"  2. Pick your 2.4 GHz Wi-Fi on the page that\n"
            f"     opens (or visit http://192.168.4.1).\n\n"
            f"  3. Wait for your claim slip, then scan it to\n"
            f"     name your agent and save a passkey.\n\n"
            f"{rule}\n\n"
            f"  The BOOT button (on the ESP32-S3 board)\n\n"
        ).encode("ascii")
        + diagram_raster
        + (
            f"\n  Find the tiny button labeled BOOT near the\n"
            f"  USB-C ports on your ESP32-S3 board.\n"
            f"  While powered on, hold BOOT, then release:\n\n"
            f"  - Hold 5 sec (Change Wi-Fi):\n"
            f"    Clears saved Wi-Fi only. Keeps your agent,\n"
            f"    groups, and data.\n"
            f"  - Hold 30 sec (Reset & give away):\n"
            f"    Clears Wi-Fi and removes your household so\n"
            f"    this printer can be claimed fresh.\n\n"
            f"{rule}\n\n\n\n\n\x1dV\x00"
        ).encode("ascii")
    )
    if len(receipt) > MAX_RECEIPT_BYTES:
        raise ValueError(f"Offline setup receipt ({len(receipt)} bytes) exceeds {MAX_RECEIPT_BYTES}-byte NVS limit")
    return receipt
