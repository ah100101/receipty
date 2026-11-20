"""Run one authenticated bench job: python3 stub/server.py RECEIPT STATE_DB DEVICE_MAC.

Set PRINTSWARM_DEVICE_SECRET and forward HTTPS to 127.0.0.1:18765.
Use a new database for each intentional print. A claimed job is never replayed.
"""
import argparse
import hashlib
import hmac
import os
import sqlite3
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

JOB_ID = "raster-1"
JOB_PATH = f"/device/jobs/{JOB_ID}"


class DeviceHandler(BaseHTTPRequestHandler):
    def respond(self, status, body=b"", content_type="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        if status != 304:
            self.send_header("Content-Length", str(len(body)))
        if self.path == "/device/firmware" and status == 200:
            self.send_header("x-MD5", self.server.firmware_md5)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def authorized(self):
        matches = hmac.compare_digest(
            self.headers.get("Authorization", "").encode(), self.server.authorization
        ) and self.headers.get("X-Device-ID") == self.server.device_id
        if not matches:
            self.respond(401)
        return matches

    def do_POST(self):
        if not self.authorized():
            return
        if self.path == "/device/poll":
            state, = self.server.database.execute("SELECT state FROM job WHERE id=1").fetchone()
            if state == "queued":
                self.respond(200, JOB_ID.encode())
            else:
                self.respond(204)
        elif self.path == JOB_PATH + "/failed":
            self.finish_job("failed")
        else:
            self.respond(404)

    def do_GET(self):
        if not self.authorized():
            return
        if self.path == "/device/firmware" and self.server.firmware is not None:
            current = self.headers.get("x-ESP32-version", "")
            if not current.isascii() or not current.isdecimal() or len(current) > 9:
                self.respond(400)
            elif int(current) >= self.server.release:
                self.respond(304)
            else:
                self.respond(200, self.server.firmware, "application/octet-stream")
            return
        if self.path != JOB_PATH:
            self.respond(404)
            return
        with self.server.database as db:
            claimed = db.execute("UPDATE job SET state='delivering' WHERE id=1 AND state='queued'").rowcount
        if claimed:
            self.respond(200, self.server.receipt, "application/octet-stream")
        else:
            self.respond(409)

    def do_DELETE(self):
        if self.authorized():
            if self.path == JOB_PATH:
                self.finish_job("delivered")
            else:
                self.respond(404)

    def finish_job(self, state):
        with self.server.database as db:
            matched = db.execute(
                "UPDATE job SET state=? WHERE id=1 AND state IN ('delivering', ?)", (state, state)
            ).rowcount
        self.respond(204 if matched else 409)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("database", type=Path)
    parser.add_argument("device_id")
    parser.add_argument("--ota-image", type=Path, help="ESP32-S3 application firmware.bin")
    parser.add_argument("--ota-version", type=int, help="positive PRINTSWARM_RELEASE built into that image")
    args = parser.parse_args()
    if (args.ota_image is None) != (args.ota_version is None):
        parser.error("Supply both --ota-image and --ota-version")
    if args.ota_version is not None and not 1 <= args.ota_version <= 999999999:
        parser.error("Expected a positive release number of at most nine digits")
    secret = os.environ["PRINTSWARM_DEVICE_SECRET"]
    if not secret:
        parser.error("PRINTSWARM_DEVICE_SECRET is empty")
    with HTTPServer(("127.0.0.1", 18765), DeviceHandler) as server:
        server.firmware = args.ota_image.read_bytes() if args.ota_image else None
        server.release = args.ota_version
        if server.firmware is not None:
            if (len(server.firmware) < 256 or server.firmware[0] != 0xE9
                    or server.firmware[12:14] != b"\x09\x00"
                    or server.firmware[32:36] != bytes.fromhex("3254cdab")):
                parser.error("Expected an ESP32-S3 application image")
            server.firmware_md5 = hashlib.md5(server.firmware).hexdigest()
        server.authorization = f"Bearer {secret}".encode()
        server.device_id = args.device_id.upper()
        server.receipt = args.receipt.read_bytes()
        if not server.receipt:
            parser.error("receipt is empty")
        server.database = sqlite3.connect(args.database)
        with server.database as db:
            db.execute("CREATE TABLE IF NOT EXISTS job (id INTEGER PRIMARY KEY, state TEXT NOT NULL)")
            db.execute("INSERT OR IGNORE INTO job VALUES (1, 'queued')")
        server.serve_forever()
