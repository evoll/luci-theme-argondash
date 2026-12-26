#!/usr/bin/env python3
"""Boot each generated ARM64 OpenWrt image with native QEMU and verify 9P startup."""
from __future__ import annotations

import base64
import gzip
import re
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ASSETS = REPO / "web" / "assets"
RELEASES = ("23.05", "24.10", "25.12")
BOOT_MARKER = "procd: - init -"


def query_qemu_tree(monitor_path: Path) -> str:
    """Return QEMU's actual device tree, including the configured 9P mount tag."""
    deadline = time.monotonic() + 5
    client: socket.socket | None = None
    while time.monotonic() < deadline:
        try:
            client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            client.settimeout(2)
            client.connect(str(monitor_path))
            break
        except OSError:
            if client is not None:
                client.close()
            client = None
            time.sleep(0.1)
    if client is None:
        return "QEMU monitor socket was unavailable."
    try:
        try:
            client.recv(4096)
        except socket.timeout:
            pass
        client.sendall(b"info qtree\n")
        chunks: list[bytes] = []
        end = time.monotonic() + 3
        while time.monotonic() < end:
            try:
                chunk = client.recv(65536)
            except socket.timeout:
                break
            if not chunk:
                break
            chunks.append(chunk)
            if b"(qemu)" in chunk:
                break
        return b"".join(chunks).decode("utf-8", errors="replace")
    except OSError as error:
        return f"QEMU monitor query failed: {error}"
    finally:
        client.close()


def boot_release(release: str) -> None:
    image_dir = ASSETS / "openwrt" / release
    with tempfile.TemporaryDirectory(prefix=f"argondash-qemu-{release}-") as temp_name:
        temp = Path(temp_name)
        rootfs = temp / "rootfs.ext4"
        bridge = temp / "wasm0"
        bridge_dir = bridge / "argondash-bridge"
        requests = bridge_dir / "requests"
        responses = bridge_dir / "responses"
        requests.mkdir(parents=True)
        responses.mkdir()
        (bridge_dir / "status").touch()
        with gzip.open(image_dir / "rootfs.ext4.gz", "rb") as source, rootfs.open("wb") as target:
            shutil.copyfileobj(source, target)

        log_path = temp / "qemu-serial.log"
        monitor_path = temp / "qemu-monitor.sock"
        command = [
            "qemu-system-aarch64",
            "-machine", "virt",
            "-cpu", "cortex-a57",
            "-nic", "none",
            "-m", "768M",
            "-smp", "1",
            "-nographic",
            "-monitor", f"unix:{monitor_path},server=on,wait=off",
            "-kernel", str(image_dir / "kernel.bin"),
            "-drive", f"file={rootfs},format=raw,if=virtio",
            "-append", "console=ttyAMA0,115200 earlycon=pl011,mmio,0x9000000 root=/dev/vda rootfstype=ext4 rootwait rw loglevel=8 no_console_suspend",
            "-fsdev", f"local,id=wasm0,path={bridge},security_model=none",
            "-device", "virtio-9p-pci,fsdev=wasm0,mount_tag=wasm0",
        ]
        with log_path.open("wb") as log:
            process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.PIPE)
            deadline = time.monotonic() + 120
            try:
                while time.monotonic() < deadline and process.poll() is None:
                    text = log_path.read_text(encoding="utf-8", errors="replace")
                    if BOOT_MARKER in text and "__ARGON_BRIDGE_READY__" in text:
                        def request(method: str, path: str, body: bytes = b"") -> tuple[int, bytes]:
                            token = str(uuid.uuid4())
                            headers = "Content-Type: application/json" if body else "Accept: text/html"
                            meta = f"{token}\n{method}\n{path}\n{headers}\n".encode()
                            def chunks(data: bytes) -> list[str]:
                                encoded = base64.b64encode(data).decode()
                                return [encoded[i:i+512] for i in range(0, len(encoded), 512)]
                            frame = "\n".join(["__ARGON_REQUEST__ " + token, *chunks(meta),
                                               "__ARGON_BODY__", *chunks(body), "__ARGON_END__", ""])
                            assert process.stdin is not None
                            process.stdin.write(frame.encode())
                            process.stdin.flush()
                            pattern = re.compile(r"__ARGON_BEGIN__ " + token + r" (\d+)\n__ARGON_HEADERS__\n([\s\S]*?)__ARGON_BODY__\n([\s\S]*?)__ARGON_END__ " + token)
                            until = time.monotonic() + 120
                            while time.monotonic() < until:
                                match = pattern.search(log_path.read_text(errors="replace").replace("\r", ""))
                                if match:
                                    return int(match[1]), gzip.decompress(base64.b64decode(match[3]))
                                time.sleep(0.1)
                            raise RuntimeError(f"OpenWrt {release}: no response to {method} {path}: {log_path.read_text()[-8000:]}")

                        status, body = request("GET", "/cgi-bin/luci/")
                        detail = body.decode(errors="replace")
                        is_login_page = status == 403 and "form-login" in detail and "luci_password" in detail
                        if not 200 <= status < 300 and not is_login_page:
                            raise RuntimeError(f"OpenWrt {release}: login HTTP {status}: {detail[:12000]}")
                        import json
                        status, body = request("POST", "/ubus/", b'{"jsonrpc":"2.0","id":"init","method":"list"}')
                        rpc = json.loads(body)
                        if status != 200 or rpc.get("id") != "init" or "result" not in rpc:
                            raise RuntimeError(f"OpenWrt {release}: ubus HTTP {status}: {body[:1000]!r}")
                        login = {"jsonrpc": "2.0", "id": 1, "method": "call", "params": [
                            "00000000000000000000000000000000", "session", "login",
                            {"username": "root", "password": ""}]}
                        status, body = request("POST", "/ubus", json.dumps(login).encode())
                        result = json.loads(body)
                        sid = result.get("result", [None, {}])[1].get("ubus_rpc_session")
                        if status != 200 or not sid:
                            raise RuntimeError(f"OpenWrt {release}: RPC login HTTP {status}: {body[:1000]!r}")
                        batch = [{"jsonrpc": "2.0", "id": i, "method": "call", "params": [sid, obj, method, args]}
                                 for i, (obj, method, args) in enumerate((
                                     ("uci", "get", {"config": "luci"}),
                                     ("luci", "getFeatures", {})), 1)]
                        status, body = request("POST", "/ubus", json.dumps(batch).encode())
                        replies = json.loads(body)
                        if status != 200 or not isinstance(replies, list) or any(
                                item.get("result", [None])[0] != 0 for item in replies):
                            raise RuntimeError(f"OpenWrt {release}: RPC batch HTTP {status}: {body[:1000]!r}")
                        print(f"OpenWrt {release}: LuCI login and authenticated ubus batch responded.")
                        return
                    time.sleep(1)
                if process.stdin is not None and process.poll() is None:
                    process.stdin.write(b"\n")
                    process.stdin.flush()
                    time.sleep(1)
                    commands = (
                        b"echo __MOUNT_AND_BRIDGE__; mount | grep /mnt/wasm0; ls -la /mnt/wasm0; ls -la /mnt/wasm0/argondash-bridge /mnt/wasm0/argondash-bridge/slots 2>&1\n"
                        b"echo __BRIDGE_PROCESS__; ps w | grep '[a]rgondash-webbridge'; logread | tail -40\n"
                        b"echo __VIRTIO_IDS_AND_TAGS__; for d in /sys/bus/virtio/devices/*; do echo DEVICE:$d; cat $d/device $d/vendor $d/mount_tag 2>/dev/null; readlink $d/driver; done\n"
                        b"echo __9P_LOGS__; dmesg | grep -iE 'virtio|9p' | tail -20\n"
                    )
                    process.stdin.write(commands)
                    process.stdin.flush()
                    time.sleep(2)
                text = log_path.read_text(encoding="utf-8", errors="replace")
                tree = query_qemu_tree(monitor_path)
                raise RuntimeError(
                    f"OpenWrt {release} did not reach init with a ready 9P bridge "
                    f"(qemu exit={process.poll()}). Serial log tail:\n{text[-12000:]}\n"
                    f"QEMU info qtree:\n{tree[-16000:]}"
                )
            finally:
                if process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=5)


for release in RELEASES:
    boot_release(release)
