#!/usr/bin/env python3
"""Safely redirect the registered Epson queue for one manual Print Layout capture."""

from __future__ import annotations

import argparse
from pathlib import Path
import signal
import subprocess
import sys
import time


ROOT = Path(__file__).resolve().parents[6]
QUEUE = "EPSON_ET_8550_Series"
ORIGINAL_URI = (
    "dnssd://EPSON%20ET-8550%20Series._ipps._tcp.local./"
    "?uuid=cfe92100-67c4-11d4-a45f-64c6d25adbed"
)
CAPTURE_URI = "socket://127.0.0.1:19100/?waiteof=true"


def run(argv: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(argv, capture_output=True, text=True, check=check)


def device_uri() -> str:
    result = run(["lpstat", "-v", QUEUE])
    prefix = f"device for {QUEUE}: "
    if not result.stdout.startswith(prefix):
        raise RuntimeError(f"Unexpected lpstat output: {result.stdout!r}")
    return result.stdout[len(prefix) :].strip()


def jobs() -> set[str]:
    result = run(["lpstat", "-o", QUEUE], check=False)
    return {
        line.split()[0]
        for line in result.stdout.splitlines()
        if line.startswith(f"{QUEUE}-")
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        raise SystemExit(f"Refusing existing output path: {output}")
    if device_uri() != ORIGINAL_URI:
        raise SystemExit("Registered Epson queue is not on the expected original URI.")
    baseline_jobs = jobs()
    if baseline_jobs:
        raise SystemExit(f"Refusing to arm with existing jobs: {sorted(baseline_jobs)}")

    capture = subprocess.Popen(
        [
            str(ROOT / ".venv/bin/python"),
            str(ROOT / "tools/capture_only.py"),
            "--output",
            str(output),
        ]
    )
    restored = False
    try:
        deadline = time.monotonic() + 10
        while not (output / "session.json").exists():
            if capture.poll() is not None:
                raise RuntimeError("Capture service exited during startup.")
            if time.monotonic() >= deadline:
                raise RuntimeError("Capture service did not become ready in 10 seconds.")
            time.sleep(0.1)
        run(["lpadmin", "-p", QUEUE, "-v", CAPTURE_URI])
        run(["cupsenable", QUEUE])
        if device_uri() != CAPTURE_URI:
            raise RuntimeError("Loopback redirect did not take effect.")
        print("Registered Epson queue now points only to loopback.")
        print("Submit exactly one Epson Print Layout job, then press Enter here.")
        input()
    finally:
        run(["cupsdisable", "-r", "Safety cleanup after Print Layout capture", QUEUE], check=False)
        new_jobs = jobs() - baseline_jobs
        for job in sorted(new_jobs):
            run(["cancel", "-x", job], check=False)
        deadline = time.monotonic() + 10
        while jobs() - baseline_jobs and time.monotonic() < deadline:
            time.sleep(0.25)
        lingering = jobs() - baseline_jobs
        if lingering:
            print(
                f"Jobs still present; leaving {QUEUE} disabled on loopback: {sorted(lingering)}",
                file=sys.stderr,
            )
        else:
            run(["lpadmin", "-p", QUEUE, "-v", ORIGINAL_URI])
            if device_uri() != ORIGINAL_URI:
                raise RuntimeError("Original DNS-SD URI was not restored.")
            run(["cupsenable", QUEUE])
            restored = True
        capture.send_signal(signal.SIGINT)
        try:
            capture.wait(timeout=10)
        except subprocess.TimeoutExpired:
            capture.terminate()
            capture.wait(timeout=5)
    if not restored:
        return 2
    print(f"Capture evidence: {output}")
    print("Original Epson URI restored; queue enabled; experiment jobs absent.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
