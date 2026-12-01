#!/usr/bin/env python3
"""Capture a read-only comparison of Epson production and research queues."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess
import uuid


ROOT = Path(__file__).resolve().parents[6]
QUEUES = (
    "EPSON_ET_8550_Series",
    "EPSON_ET_8550_Series_2",
    "ET8550_Research",
)


def command(argv: list[str]) -> dict[str, object]:
    completed = subprocess.run(argv, capture_output=True, text=True, check=False)
    return {
        "argv": argv,
        "returncode": completed.returncode,
        "stdout": completed.stdout,
        "stderr": completed.stderr,
    }


def ppd_record(queue: str) -> dict[str, object]:
    path = Path("/etc/cups/ppd") / f"{queue}.ppd"
    if not path.exists():
        return {"path": str(path), "exists": False}
    payload = path.read_bytes()
    interesting = []
    prefixes = (
        b"*NickName:",
        b"*Manufacturer:",
        b"*ModelName:",
        b"*Product:",
        b"*cupsFilter",
        b"*cupsFilter2",
    )
    for line in payload.splitlines():
        if line.startswith(prefixes):
            interesting.append(line.decode("utf-8", errors="replace"))
    return {
        "path": str(path),
        "exists": True,
        "size": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(),
        "selected_lines": interesting,
    }


def main() -> int:
    output = ROOT / "artifacts" / "queue-comparisons" / uuid.uuid4().hex
    output.mkdir(parents=True)
    report: dict[str, object] = {
        "queues": {},
        "global": {
            "devices": command(["lpstat", "-v"]),
            "default": command(["lpstat", "-d"]),
        },
    }
    queue_reports = report["queues"]
    assert isinstance(queue_reports, dict)
    for queue in QUEUES:
        queue_reports[queue] = {
            "printer": command(["lpstat", "-l", "-p", queue]),
            "device": command(["lpstat", "-v", queue]),
            "options": command(["lpoptions", "-p", queue]),
            "ppd": ppd_record(queue),
        }
    destination = output / "queues.json"
    destination.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(destination)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
