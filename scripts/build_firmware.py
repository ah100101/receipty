# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["platformio==6.1.18", "pip==25.3"]
# ///
"""Compile the firmware and package it for the standard Printswarm installer."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from firmware_bundle import FLASH_FILES, read_bundle

ROOT = Path(__file__).resolve().parents[1]


def package(images, output):
    if output.exists():
        raise FileExistsError(f"Choose a new output directory: {output}")
    if images.keys() != FLASH_FILES.keys():
        raise ValueError("Unexpected PlatformIO flash layout")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as staging:
        directory = Path(staging) / "bundle"
        directory.mkdir()
        checksums = {}
        for offset, name in FLASH_FILES.items():
            path = directory / name
            shutil.copyfile(images[offset], path)
            checksums[name] = hashlib.sha256(path.read_bytes()).hexdigest()
        manifest = {"profile": "printswarm-s3-8mb", "deviceAuth": "p256-v1", "benchRelay": True, "benchBypass": True, "sha256": checksums}
        (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        read_bundle(directory)
        directory.rename(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path, help="new release or local custom bundle directory")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Output already exists. Choose a new directory for the build.")
    command = [sys.executable, "-m", "platformio", "run", "-d", str(ROOT / "firmware"), "-e", "printswarm-s3"]
    subprocess.run(command, check=True)
    output = subprocess.check_output([*command, "-t", "idedata"], text=True)
    metadata = next(json.loads(line) for line in output.splitlines() if line.startswith("{"))
    images = {int(image["offset"], 0): Path(image["path"]) for image in metadata["extra"]["flash_images"]}
    images[int(metadata["extra"]["application_offset"], 0)] = Path(metadata["prog_path"]).with_suffix(".bin")
    package(images, args.output.resolve())
    print(f"Verified firmware bundle: {args.output}")


if __name__ == "__main__":
    main()
