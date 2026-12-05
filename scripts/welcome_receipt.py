"""The offline onboarding manual and Wi-Fi setup slip a newly installed board prints before it has a network."""
import math
import struct

import qrcode

PAPER_WIDTH_DOTS = 576
TEXT_COLUMNS = 48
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
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
}


def escape_wifi_qr(value):
    for special in ("\\", ";", ",", '"', ":"):
        value = value.replace(special, "\\" + special)
    return value


def assert_printable_ascii(value, label):
    if not value or any(ord(character) < 32 or ord(character) > 126 for character in value):
        raise ValueError(f"{label} must contain only printable ASCII characters")


def centered_line(text):
    return text.center(TEXT_COLUMNS).rstrip()


def pack_raster(grid, right_dot):
    stride_bytes = math.ceil(right_dot / 8)
    height_dots = len(grid)
    raster_bytes = bytearray(stride_bytes * height_dots)
    for row_index, row in enumerate(grid):
        row_offset = row_index * stride_bytes
        for dot_x in range(right_dot):
            if row[dot_x]:
                raster_bytes[row_offset + (dot_x >> 3)] |= 128 >> (dot_x & 7)
    return b"\x1dv0\x00" + struct.pack("<HH", stride_bytes, height_dots) + bytes(raster_bytes)


def centered_raster(bit_rows, scale):
    width_dots = len(bit_rows[0]) * scale
    height_dots = len(bit_rows) * scale
    left_dot = (PAPER_WIDTH_DOTS - width_dots) // 2
    right_dot = left_dot + width_dots
    grid = [[False] * right_dot for _ in range(height_dots)]
    for source_y, row in enumerate(bit_rows):
        for source_x, is_black in enumerate(row):
            if not is_black:
                continue
            target_x_start = left_dot + source_x * scale
            for offset_y in range(scale):
                target_row = grid[source_y * scale + offset_y]
                for offset_x in range(scale):
                    target_row[target_x_start + offset_x] = True
    return pack_raster(grid, right_dot)


def esp32_boot_diagram():
    diagram_height = 136
    grid = [[False] * PAPER_WIDTH_DOTS for _ in range(diagram_height)]

    def fill_rect(left, top, right, bottom, ink=True):
        for dot_y in range(max(0, top), min(diagram_height, bottom)):
            for dot_x in range(max(0, left), min(PAPER_WIDTH_DOTS, right)):
                grid[dot_y][dot_x] = ink

    def stroke_rect(left, top, right, bottom, thickness=2):
        fill_rect(left, top, right, top + thickness)
        fill_rect(left, bottom - thickness, right, bottom)
        fill_rect(left, top, left + thickness, bottom)
        fill_rect(right - thickness, top, right, bottom)

    def draw_label(text, start_x, start_y, scale=2, ink=True):
        cursor_x = start_x
        for character in text:
            glyph = FONT_5X7[character]
            for glyph_y, glyph_row in enumerate(glyph):
                for glyph_x, pixel in enumerate(glyph_row):
                    if pixel == "1":
                        fill_rect(
                            cursor_x + glyph_x * scale,
                            start_y + glyph_y * scale,
                            cursor_x + (glyph_x + 1) * scale,
                            start_y + (glyph_y + 1) * scale,
                            ink,
                        )
            cursor_x += 6 * scale

    board_left, board_top, board_right, board_bottom = 196, 4, 380, 104
    stroke_rect(board_left, board_top, board_right, board_bottom, thickness=3)

    for pin_y in range(board_top + 10, board_bottom - 8, 9):
        fill_rect(board_left + 7, pin_y, board_left + 11, pin_y + 4)
        fill_rect(board_right - 11, pin_y, board_right - 7, pin_y + 4)

    stroke_rect(board_left + 24, board_top + 10, board_right - 24, board_top + 48, thickness=2)
    draw_label("ESP32-S3", board_left + 42, board_top + 22, scale=2)

    stroke_rect(board_left + 36, board_top + 60, board_left + 58, board_top + 80, thickness=2)
    draw_label("RST", board_left + 38, board_top + 84, scale=1)

    boot_left, boot_top, boot_right, boot_bottom = board_right - 58, board_top + 58, board_right - 34, board_top + 82
    fill_rect(boot_left, boot_top, boot_right, boot_bottom, ink=True)
    fill_rect(boot_left + 7, boot_top + 7, boot_right - 7, boot_bottom - 7, ink=False)

    arrow_y = (boot_top + boot_bottom) // 2
    fill_rect(boot_right + 8, arrow_y - 1, board_right + 26, arrow_y + 2)
    for step in range(7):
        fill_rect(boot_right + 8 + step, arrow_y - step, boot_right + 10 + step, arrow_y + step + 1)
    fill_rect(board_right + 30, arrow_y - 13, board_right + 102, arrow_y + 13, ink=True)
    draw_label("BOOT", board_right + 43, arrow_y - 7, scale=2, ink=False)

    stroke_rect(board_left + 30, board_bottom - 2, board_left + 74, board_bottom + 10, thickness=3)
    stroke_rect(board_right - 74, board_bottom - 2, board_right - 30, board_bottom + 10, thickness=3)

    draw_label("PRINTER", board_left - 12, board_bottom + 16, scale=2)
    draw_label("POWER", board_right - 60, board_bottom + 16, scale=2)

    return pack_raster(grid, board_right + 104)


def welcome_receipt(network, password):
    assert_printable_ascii(network, "network")
    assert_printable_ascii(password, "password")

    mark_bits = [[pixel == "1" for pixel in row] for row in APP_MARK_TILE]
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
    rule = "  " + ("-" * (TEXT_COLUMNS - 4))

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
