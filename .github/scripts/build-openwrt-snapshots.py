#!/usr/bin/env python3
"""Create matching QEMU migration streams before the guest mounts browser 9P."""
import gzip
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[2]
assets = root / "web/assets/openwrt"
qemu = os.environ.get("ARGON_QEMU", "qemu-system-aarch64")
romdir = root / "web/assets/qemu"

def command(stream, name, arguments=None):
    request = {"execute": name}
    if arguments:
        request["arguments"] = arguments
    stream.write((json.dumps(request) + "\n").encode())
    stream.flush()
    while True:
        reply = json.loads(stream.readline())
        if "error" in reply:
            raise RuntimeError(reply["error"])
        if "return" in reply:
            return reply["return"]

for series in ("23.05", "24.10", "25.12"):
    directory = assets / series
    with tempfile.TemporaryDirectory(prefix="argon-snapshot-", dir=os.environ.get("RUNNER_TEMP")) as temp:
        tmp = Path(temp)
        disk = tmp / "rootfs.ext4"
        with gzip.open(directory / "rootfs.ext4.gz", "rb") as src, disk.open("wb") as dst:
            import shutil
            shutil.copyfileobj(src, dst)
        bridge = tmp / "bridge"
        bridge.mkdir()
        state = tmp / "state"
        qmp = tmp / "qmp"
        log = tmp / "serial.log"
        args = [qemu, "-display", "none", "-monitor", "none", "-serial", "stdio",
                "-m", "256M", "-smp", "1", "-accel", "tcg,tb-size=128", "-nic", "none",
                "-L", str(romdir), "-machine", "virt", "-cpu", "cortex-a57",
                "-kernel", str(directory / "kernel.bin"),
                "-drive", f"if=virtio,format=raw,cache=unsafe,file={disk}",
                "-append", "console=ttyAMA0,115200 earlycon=pl011,mmio,0x9000000 root=/dev/vda rootfstype=ext4 rootwait rw loglevel=7 nokaslr no_console_suspend argondash_snapshot=1",
                "-fsdev", f"local,id=wasm0,path={bridge},security_model=none",
                "-device", "virtio-9p-pci,fsdev=wasm0,mount_tag=wasm0",
                "-qmp", f"unix:{qmp},server=on,wait=off"]
        with log.open("wb") as output:
            proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=output, stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic() + 180
                while b"__ARGON_SNAPSHOT_POINT__" not in log.read_bytes():
                    if proc.poll() is not None or time.monotonic() > deadline:
                        raise RuntimeError(f"{series} did not reach snapshot gate: {log.read_text(errors='replace')[-5000:]}")
                    time.sleep(0.5)
                with socket.socket(socket.AF_UNIX) as sock:
                    sock.connect(str(qmp))
                    with sock.makefile("rwb") as stream:
                        json.loads(stream.readline())
                        command(stream, "qmp_capabilities")
                        command(stream, "migrate", {"uri": f"file:{state}"})
                        deadline = time.monotonic() + 180
                        while True:
                            result = command(stream, "query-migrate")
                            if result.get("status") == "completed":
                                break
                            if result.get("status") in ("failed", "cancelled") or time.monotonic() > deadline:
                                raise RuntimeError(f"Migration failed: {result}")
                            time.sleep(0.5)
                # The guest is stopped at the gate and has not mounted 9P.
                for source, target in ((state, "state.mig.gz"), (disk, "snapshot.ext4.gz")):
                    with source.open("rb") as src, gzip.open(directory / target, "wb", compresslevel=1) as dst:
                        shutil.copyfileobj(src, dst)
                print(f"{series}: snapshot created", flush=True)
            finally:
                proc.terminate()
                proc.wait(timeout=10)
