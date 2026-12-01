#!/usr/bin/env python3
"""Replay a captured CUPS raster through Epson's filter without CUPS.

The filter's stdout and stderr are captured below artifacts.  DEVICE_URI is
forced to loopback, so the physical printer cannot be contacted.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import resource
import shlex
import subprocess
import time
from pathlib import Path


EXPECTED_FILTER_SHA256 = "a9c2d9a27e9be63f694bee392b7e3d012b52ef9c6b1bac27dd55c57d02632ab4"
DEFAULT_FILTER = Path(
    "/Library/Printers/EPSON/InkjetPrinter2/Filter/"
    "rastertoescpII.app/Contents/MacOS/rastertoescpII"
)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def parse_metadata(path: Path) -> dict[int, str]:
    arguments: dict[int, str] = {}
    for line in path.read_text().splitlines():
        if not line.startswith("argv["):
            continue
        key, value = line.split("=", 1)
        arguments[int(key.removeprefix("argv[").removesuffix("]"))] = value
    required = set(range(1, 6))
    if not required.issubset(arguments):
        raise ValueError(f"missing captured arguments: {sorted(required - arguments.keys())}")
    return arguments


def limit_output_size() -> None:
    resource.setrlimit(resource.RLIMIT_FSIZE, (512 * 1024 * 1024, 512 * 1024 * 1024))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("capture", type=Path, help="job capture directory")
    parser.add_argument("--filter", type=Path, default=DEFAULT_FILTER)
    parser.add_argument(
        "--copy-mode",
        action="append",
        default=[],
        help="value appended as CopyMode=VALUE; use 'absent' for an unchanged ticket",
    )
    parser.add_argument("--timeout", type=int, default=90)
    args = parser.parse_args()

    capture = args.capture.resolve()
    raster = capture / "input.raster"
    metadata = capture / "metadata.txt"
    if not raster.is_file() or not metadata.is_file():
        parser.error(f"capture must contain input.raster and metadata.txt: {capture}")
    if sha256(args.filter) != EXPECTED_FILTER_SHA256:
        parser.error("filter hash does not match the restored Epson 13.51 executable")

    captured = parse_metadata(metadata)
    modes = args.copy_mode or ["absent", "0", "1"]
    root = capture.parents[3]
    output_root = root / "artifacts" / "offline-replay" / time.strftime("%Y%m%d-%H%M%S")
    output_root.mkdir(parents=True)
    summary: list[dict[str, object]] = []

    for mode in modes:
        run_dir = output_root / f"copy-mode-{mode}"
        run_dir.mkdir()
        options = captured[5]
        if mode != "absent":
            options = f"{options} CopyMode={shlex.quote(mode)}"
        command = [
            "EPSON_ET_8550_Series",
            captured[1],
            captured[2],
            captured[3],
            captured[4],
            options,
        ]
        environment = {
            "PATH": "/usr/bin:/usr/sbin:/bin:/usr/libexec/cups/filter",
            "HOME": str(run_dir),
            "TMPDIR": str(run_dir),
            "LANG": "en_US.UTF-8",
            "APPLE_LANGUAGE": "en-US",
            "PPD": "/private/etc/cups/ppd/EPSON_ET_8550_Series.ppd",
            "CONTENT_TYPE": "application/vnd.cups-raster",
            "FINAL_CONTENT_TYPE": "application/vnd.cups-raster",
            "PRINTER": "EPSON_ET_8550_Series",
            "PRINTER_INFO": "EPSON ET-8550 Series",
            "DEVICE_URI": "socket://127.0.0.1:9",
            "CUPS_FILETYPE": "document",
        }
        started = time.monotonic()
        with raster.open("rb") as source, (run_dir / "output.prn").open("wb") as output, (
            run_dir / "stderr.txt"
        ).open("wb") as stderr:
            try:
                completed = subprocess.run(
                    command,
                    executable=str(args.filter),
                    stdin=source,
                    stdout=output,
                    stderr=stderr,
                    env=environment,
                    timeout=args.timeout,
                    check=False,
                    preexec_fn=limit_output_size,
                )
                returncode: int | str = completed.returncode
            except subprocess.TimeoutExpired:
                returncode = "timeout"
        result = {
            "copy_mode": mode,
            "returncode": returncode,
            "duration_seconds": round(time.monotonic() - started, 3),
            "output_bytes": (run_dir / "output.prn").stat().st_size,
            "stderr_bytes": (run_dir / "stderr.txt").stat().st_size,
        }
        (run_dir / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        summary.append(result)
        print(json.dumps(result))

    (output_root / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(f"evidence: {output_root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
