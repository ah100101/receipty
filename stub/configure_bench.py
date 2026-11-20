"""Create the private build header. See the bring-up guide for the inputs."""
import argparse
import getpass
import os
from pathlib import Path
from urllib.parse import urlsplit

def write_config(url, cert, ssid, password, secret):
    if urlsplit(url).scheme != "https" or not urlsplit(url).hostname:
        raise ValueError("Expected an HTTPS endpoint")
    if "-----BEGIN CERTIFICATE-----" not in cert or not ssid or not secret:
        raise ValueError("Expected a PEM root certificate, Wi-Fi name and device secret")
    values = dict(serviceUrl=url.rstrip("/"), trustedRoot=cert, wifiName=ssid,
                  wifiPassword=password, deviceSecret=secret)
    write_header("bench_config.h", values)


def write_header(filename, values):
    header = Path(__file__).resolve().parents[1] / "firmware/include" / filename
    header.parent.mkdir(exist_ok=True)
    with open(header, "w", opener=lambda path, flags: os.open(path, flags, 0o600)) as out:
        out.write("#pragma once\n")
        for name, value in values.items():
            escaped = "".join(f"\\{byte:03o}" for byte in (value.encode() if isinstance(value, str) else value))
            out.write(f'static constexpr char {name}[] = "{escaped}";\n')

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("ca_pem", type=Path)
    args = parser.parse_args()
    write_config(args.url, args.ca_pem.read_text(), input("Wi-Fi name: "),
                 getpass.getpass("Wi-Fi password: "), os.environ["PRINTSWARM_DEVICE_SECRET"])
