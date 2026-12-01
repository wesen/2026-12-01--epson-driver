#!/usr/bin/env python3
"""Inspect the stable leading fields of an Apple `UNIRAST` capture.

This is deliberately a header inspector, not a claimed full URF specification.
The observed width and height fields at offsets 24 and 28 are big-endian
32-bit integers in the macOS `rastertopwg` output captured by script 20.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path


def inspect(path: Path) -> dict[str, object]:
    data = path.read_bytes()
    if len(data) < 32 or data[:8] != b"UNIRAST\0":
        raise ValueError("not a complete Apple UNIRAST capture")
    return {
        "path": str(path),
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "magic": data[:8].decode("ascii"),
        "header_hex": data[:32].hex(),
        "observed_width_pixels": int.from_bytes(data[24:28], "big"),
        "observed_height_pixels": int.from_bytes(data[28:32], "big"),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(inspect(args.capture), indent=2))
    except ValueError as exc:
        parser.error(str(exc))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
