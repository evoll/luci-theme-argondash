#!/usr/bin/env python3
"""Exercise the actual guest mailbox and LuCI login on native QEMU."""
import gzip
import shutil
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from urllib.parse import urlencode

assets = Path(__file__).resolve().parents[2] / "web/assets"
for series in ("23.05", "24.10", "25.12"):
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        image = assets / "openwrt" / series
        disk, mailbox, log = tmp / "root", tmp / "mailbox", tmp / "log"
        with gzip.open(image / "rootfs.ext4.gz", "rb") as src, disk.open("wb") as dst:
            shutil.copyfileobj(src, dst)
        with mailbox.open("wb") as f:
            f.truncate(24 * 1024 * 1024)
        args = ["qemu-system-aarch64", "-machine", "virt", "-cpu", "cortex-a57",
                "-nic", "none", "-m", "256M", "-smp", "1", "-display", "none",
                "-monitor", "none", "-serial", "stdio", "-kernel", str(image / "kernel.bin"),
                "-drive", f"file={disk},format=raw,if=virtio,cache=unsafe",
                "-drive", f"file={mailbox},format=raw,if=virtio,cache=unsafe",
                "-append", "console=ttyAMA0,115200 root=/dev/vda rootfstype=ext4 rootwait rw nokaslr argondash_snapshot=1"]
        with log.open("wb") as output:
            proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=output, stderr=subprocess.STDOUT)
            try:
                def wait_for(predicate, seconds):
                    deadline = time.monotonic() + seconds
                    while time.monotonic() < deadline and proc.poll() is None:
                        if predicate():
                            return
                        time.sleep(.1)
                    raise RuntimeError(f"{series}: timeout: {log.read_text(errors='replace')[-6000:]}")
                wait_for(lambda: b"__ARGON_SNAPSHOT_POINT__" in log.read_bytes(), 180)
                proc.stdin.write(b"\n")
                proc.stdin.flush()
                wait_for(lambda: b"__ARGON_BRIDGE_READY__" in log.read_bytes(), 60)
                def request(method, path, body=b"", cookie=""):
                    token = str(uuid.uuid4())
                    meta = (f"{token}\n{method}\n{path}\nX-ArgonDash-Language: en\n"
                            "Accept: text/html\nContent-Type: application/x-www-form-urlencoded\n"
                            + (f"Cookie: {cookie}\n" if cookie else "")).encode()
                    with mailbox.open("r+b", buffering=0) as f:
                        f.seek(0); f.write(bytes(4096))
                        f.seek(4096); f.write(meta)
                        f.seek(131072); f.write(body)
                        f.seek(0); f.write(f"REQ {token} {len(meta)} {len(body)}\n".encode().ljust(4096, b"\0"))
                        proc.stdin.write(b"__ARGON_MAILBOX__\n")
                        proc.stdin.flush()
                        result = []
                        def done():
                            f.seek(0)
                            fields = f.read(256).split(b"\n", 1)[0].decode(errors="replace").split()
                            if len(fields) == 5 and fields[:2] == ["DONE", token]:
                                result.extend(fields[2:])
                                return True
                            return False
                        wait_for(done, 180)
                        status, hl, bl = map(int, result)
                        f.seek(2097152); headers = f.read(hl).decode(errors="replace")
                        f.seek(3145728); data = f.read(bl)
                        return status, headers, data
                status, _, page = request("GET", "/cgi-bin/luci/")
                assert status in (200, 403) and b"luci_password" in page, (status, page[:500])
                status, headers, page = request("POST", "/cgi-bin/luci/", urlencode(
                    {"luci_username": "root", "luci_password": ""}).encode())
                assert status in (200, 302, 303), (status, page[:500])
                cookies = "; ".join(line.split(":", 1)[1].strip().split(";", 1)[0]
                    for line in headers.splitlines() if line.lower().startswith("set-cookie:"))
                assert cookies, headers
                status, _, page = request("GET", "/cgi-bin/luci/admin/status/overview", cookie=cookies)
                assert status == 200 and b"luci_password" not in page, (status, page[:500])
                print(f"{series}: native LuCI login and authenticated overview passed", flush=True)
            finally:
                proc.terminate()
                proc.wait(timeout=10)
