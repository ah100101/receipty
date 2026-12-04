"""Read and verify the release format for the Receipty 8 MB ESP32-S3 profile."""
import hashlib
import json
import struct
from pathlib import Path

SHIPPED = Path(__file__).resolve().parents[1] / "firmware/releases/v0.4"
FLASH_FILES = {
    0x0000: "bootloader.bin",
    0x8000: "partitions.bin",
    0xE000: "boot_app0.bin",
    0x10000: "firmware.bin",
}


def read_bundle(directory):
    manifest = json.loads((directory / "manifest.json").read_text())
    if manifest["profile"] != "receipty-s3-8mb" or set(manifest["sha256"]) != set(FLASH_FILES.values()):
        raise ValueError("Unexpected firmware profile or file list")
    images = {}
    for address, name in FLASH_FILES.items():
        path = directory / name
        data = path.read_bytes()
        if not data or hashlib.sha256(data).hexdigest() != manifest["sha256"][name]:
            raise ValueError(f"Firmware checksum failed for {name}")
        images[address] = path
    table = images[0x8000].read_bytes()
    partitions = {}
    for offset in range(0, len(table), 32):
        magic, _, _, address, size, label, _ = struct.unpack_from("<HBBII16sI", table, offset)
        if magic != 0x50AA:
            break
        partitions[label.rstrip(b"\0").decode()] = (address, size)
    expected = {"nvs": (0x9000, 0x5000), "otadata": (0xE000, 0x2000),
                "app0": (0x10000, 0x330000), "app1": (0x340000, 0x330000),
                "provision": (0x670000, 0x10000)}
    if any(partitions.get(name) != layout for name, layout in expected.items()):
        raise ValueError("Partition table does not match the Receipty 8 MB profile")
    for address, limit in [(0, 0x8000), (0x8000, 0x1000), (0xE000, 0x2000), (0x10000, expected["app0"][1])]:
        if images[address].stat().st_size > limit:
            raise ValueError(f"Firmware image at {address:#x} exceeds its region")
    return images, {name: partitions[name] for name in ("nvs", "provision")}
