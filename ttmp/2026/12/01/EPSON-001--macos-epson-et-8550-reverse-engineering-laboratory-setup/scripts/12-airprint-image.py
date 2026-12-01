#!/usr/bin/env python3
"""Plan or submit a simple ET-8550 AirPrint image job.

The script is plan-only unless --submit is supplied.  It bypasses Epson's
crashing vendor filters by targeting the existing driverless/AirPrint queue.
"""

from __future__ import annotations

import argparse
import shlex
import subprocess
from pathlib import Path


DEFAULT_QUEUE = "EPSON_ET_8550_Series_2"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("image", type=Path)
    parser.add_argument("--queue", default=DEFAULT_QUEUE)
    parser.add_argument("--page-size", default="Letter")
    parser.add_argument("--media-type", default="stationery")
    parser.add_argument("--input-slot", default="main")
    parser.add_argument("--quality", choices=("Normal", "High"), default="Normal")
    parser.add_argument("--submit", action="store_true")
    args = parser.parse_args()

    image = args.image.resolve()
    if not image.is_file():
        parser.error(f"image does not exist: {image}")

    command = [
        "lp",
        "-d",
        args.queue,
        "-t",
        f"ET-8550 AirPrint image: {image.name}",
        "-o",
        f"PageSize={args.page_size}",
        "-o",
        f"MediaType={args.media_type}",
        "-o",
        f"InputSlot={args.input_slot}",
        "-o",
        "ColorModel=RGB",
        "-o",
        f"cupsPrintQuality={args.quality}",
        "-o",
        "sides=one-sided",
        "-o",
        "fit-to-page",
        str(image),
    ]
    print(shlex.join(command))
    if not args.submit:
        print("Plan only. Add --submit to create a physical print job.")
        return 0
    return subprocess.run(command, check=False).returncode


if __name__ == "__main__":
    raise SystemExit(main())
