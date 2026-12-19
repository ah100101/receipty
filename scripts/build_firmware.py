# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["platformio==6.1.18", "pip==25.3"]
# ///
"""Compile the firmware and package it for the standard Receipty installer and OTA releases."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from firmware_bundle import FLASH_FILES, read_bundle

ROOT = Path(__file__).resolve().parents[1]
VERSION_PATTERN = re.compile(r"^v\d+\.\d+(?:\.\d+)?(?:-[a-z0-9]+)?$")


def package(images, output, *, version, build):
    if output.exists():
        raise FileExistsError(f"Choose a new output directory: {output}")
    if images.keys() != FLASH_FILES.keys():
        raise ValueError("Unexpected PlatformIO flash layout")
    firmware_bytes = images[0x10000].read_bytes()
    expected_sentinel = f"RECEIPTY_FW_SENTINEL:{version}:build={build}".encode("ascii")
    if expected_sentinel not in firmware_bytes:
        raise ValueError(
            f"Compiled firmware.bin is missing expected sentinel {expected_sentinel.decode()!r}. "
            "Check PLATFORMIO_BUILD_FLAGS and release_signing_keys.h."
        )
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as staging:
        directory = Path(staging) / "bundle"
        directory.mkdir()
        checksums = {}
        for offset, name in FLASH_FILES.items():
            path = directory / name
            shutil.copyfile(images[offset], path)
            checksums[name] = hashlib.sha256(path.read_bytes()).hexdigest()
        manifest = {
            "profile": "receipty-s3-8mb",
            "version": version,
            "build": build,
            "bytes": len(firmware_bytes),
            "deviceAuth": "p256-v1",
            "otaV1": True,
            "crtBundle": True,
            "benchBypass": True,
            "sha256": checksums,
        }
        (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        read_bundle(directory)
        directory.rename(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path, help="new release or local custom bundle directory")
    parser.add_argument("--version", required=True, help="release version tag, e.g. v0.6")
    parser.add_argument("--build", required=True, type=int, help="strictly increasing positive integer build number")
    args = parser.parse_args()
    if not VERSION_PATTERN.fullmatch(args.version) or len(args.version) > 32:
        parser.error("Version must look like v0.6 or v0.6.1 (lowercase, max 32 chars)")
    if args.build <= 0:
        parser.error("--build must be a positive integer")
    if args.output.exists():
        parser.error("Output already exists. Choose a new directory for the build.")

    env = dict(os.environ)
    env["PLATFORMIO_BUILD_FLAGS"] = (
        f'-DPROVISIONED_DEVICE -DRECEIPTY_FIRMWARE_VERSION=\\"{args.version}\\" '
        f"-DRECEIPTY_FIRMWARE_BUILD={args.build}"
    )
    command = [sys.executable, "-m", "platformio", "run", "-d", str(ROOT / "firmware"), "-e", "receipty-s3"]
    subprocess.run(command, check=True, env=env)
    output = subprocess.check_output([*command, "-t", "idedata"], text=True, env=env)
    metadata = next(json.loads(line) for line in output.splitlines() if line.startswith("{"))
    images = {int(image["offset"], 0): Path(image["path"]) for image in metadata["extra"]["flash_images"]}
    images[int(metadata["extra"]["application_offset"], 0)] = Path(metadata["prog_path"]).with_suffix(".bin")
    package(images, args.output.resolve(), version=args.version, build=args.build)
    print(f"Verified firmware bundle: {args.output} ({args.version}, build {args.build})")


if __name__ == "__main__":
    main()
