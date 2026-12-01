#!/usr/bin/env python3
"""Build an ET-8550 ESC/P-R2 image job; submit only with explicit opt-in."""
from __future__ import annotations
import argparse
import json
import subprocess
import sys
from pathlib import Path
from epsonctl import render_image

ROOT = Path(__file__).resolve().parents[1]
IMAGE = ROOT / "tools" / "escpr_image.py"
CAPTURE = ROOT / "ttmp" / "2026" / "12" / "01" / "EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup" / "scripts" / "22-capture-linux-escpr2.sh"
SUBMIT = ROOT / "ttmp" / "2026" / "12" / "01" / "EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup" / "scripts" / "23-submit-native-escpr.sh"


def adjustment(value: int, name: str) -> int:
    if not -25 <= value <= 25:
        raise ValueError(f"{name} must be between -25 and 25")
    return value


def build(input_file: Path, evidence: Path, brightness: int, contrast: int, saturation: int,
          cyan: int = 0, magenta: int = 0, yellow: int = 0, shadows: int = 0, highlights: int = 0) -> Path:
    for name, value in {"brightness": brightness, "contrast": contrast, "saturation": saturation}.items():
        adjustment(value, name)
    raw = evidence / "filter-input.rgb"
    output = evidence / "filter-output"
    adjusted = input_file
    local = {"cyan": cyan, "magenta": magenta, "yellow": yellow, "shadows": shadows, "highlights": highlights}
    for name, value in local.items():
        adjustment(value, name)
    if any(local.values()):
        adjusted = evidence / "local-adjusted.png"
        render_image(input_file, adjusted, cyan=cyan, magenta=magenta, yellow=yellow, shadows=shadows, highlights=highlights)
    subprocess.run([sys.executable, str(IMAGE), "--input", str(adjusted), "--output", str(raw)], check=True)
    subprocess.run([str(CAPTURE), "--filter-input", str(raw), str(output), str(brightness), str(contrast), str(saturation)], check=True)
    return output / "output.escpr"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, required=True, help="directory under this repository")
    parser.add_argument("--brightness", type=int, default=0)
    parser.add_argument("--contrast", type=int, default=0)
    parser.add_argument("--saturation", type=int, default=0)
    for name in ("cyan", "magenta", "yellow", "shadows", "highlights"):
        parser.add_argument(f"--{name}", type=int, default=0, help="local model pending native ET-8550 record capture")
    parser.add_argument("--confirm-submit", action="store_true")
    args = parser.parse_args()
    try:
        stream = build(args.input, args.evidence, args.brightness, args.contrast, args.saturation,
                       args.cyan, args.magenta, args.yellow, args.shadows, args.highlights)
    except (ValueError, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))
    result = {"stream": str(stream), "submission": "not submitted"}
    if args.confirm_submit:
        submission = args.evidence / "submission"
        subprocess.run([str(SUBMIT), str(stream), str(submission), "--confirm-submit"], check=True)
        result["submission"] = "submitted"
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
