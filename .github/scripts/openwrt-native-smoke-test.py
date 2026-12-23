#!/usr/bin/env python3
"""Boot each generated ARM64 OpenWrt image with native QEMU and verify 9P startup."""
from __future__ import annotations

import gzip
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ASSETS = REPO / "web" / "assets"
RELEASES = ("23.05", "24.10", "25.12")
BOOT_MARKER = "procd: - init complete -"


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
        (bridge / "argondash-bridge" / "requests").mkdir(parents=True)
        (bridge / "argondash-bridge" / "responses").mkdir(parents=True)
        with gzip.open(image_dir / "rootfs.ext4.gz", "rb") as source, rootfs.open("wb") as target:
            shutil.copyfileobj(source, target)

        log_path = temp / "qemu-serial.log"
        monitor_path = temp / "qemu-monitor.sock"
        command = [
            "qemu-system-aarch64",
            "-machine", "virt",
            "-cpu", "cortex-a57",
            "-m", "768M",
            "-smp", "1",
            "-nographic",
            "-monitor", f"unix:{monitor_path},server=on,wait=off",
            "-kernel", str(image_dir / "kernel.bin"),
            "-drive", f"file={rootfs},format=raw,if=virtio",
            "-append", "console=ttyAMA0,115200 earlycon=pl011,mmio,0x9000000 root=/dev/vda rootfstype=ext4 rootwait rw loglevel=8 no_console_suspend",
            "-fsdev", f"local,id=wasm0,path={bridge},security_model=none",
            "-device", "virtio-9p-device,fsdev=wasm0,mount_tag=wasm0",
        ]
        with log_path.open("wb") as log:
            process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.PIPE)
            deadline = time.monotonic() + 120
            try:
                while time.monotonic() < deadline and process.poll() is None:
                    text = log_path.read_text(encoding="utf-8", errors="replace")
                    if BOOT_MARKER in text and (bridge / "argondash-bridge" / "status").is_file():
                        print(f"OpenWrt {release}: native QEMU reached init and mounted the ArgonDash 9P bridge.")
                        return
                    time.sleep(1)
                if process.stdin is not None and process.poll() is None:
                    process.stdin.write(b"\n")
                    process.stdin.flush()
                    time.sleep(1)
                    commands = (
                        b"echo __9P_FILES__; find /lib/modules -type f | grep -E '/(9p|virtio)' | head -40; ls /etc/modules.d/*9p* 2>/dev/null\n"
                        b"echo __VIRTIO_IDS__; for d in /sys/bus/virtio/devices/*; do echo DEVICE:$d; cat $d/device $d/vendor 2>/dev/null; readlink $d/driver; done\n"
                        b"echo __VIRTIO_DRIVERS__; ls -la /sys/bus/virtio/drivers 2>/dev/null\n"
                        b"echo __MODPROBE__; modprobe -v 9pnet_virtio; echo modprobe_status:$?\n"
                        b"echo __KERNEL_CONFIG__; zcat /proc/config.gz 2>/dev/null | grep -E 'CONFIG_NET_9P|CONFIG_VIRTIO_9P'; echo config_status:$?\n"
                        b"echo __9P_DMESG__; dmesg | grep -iE 'virtio|9p' | tail -20\n"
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
