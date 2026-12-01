#!/usr/bin/env python3
"""Build and inspect the macOS driver's static ESC/Page S04 color command.

This reproduces the byte layout constructed by
``CESCPageS04SetColorControl::InitializeClass`` in the installed Epson macOS
driver.  It is an offline research fixture: it does not submit, relay, or
otherwise send printer data.  Its use for the ET-8550 is deliberately blocked
on model-family evidence; the driver's direct ET-8550 path observed so far is
ESC/P-R2, while this command belongs to its ESC/Page S04 implementation.
"""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict, dataclass
from pathlib import Path


SIGNATURE = b"eps{I"
COMMAND_ID = ord("K")
PARAMETER_COUNT = 24
FRAME_PREFIX = b"\x1d" + str(PARAMETER_COUNT).encode("ascii") + SIGNATURE
FRAME_LENGTH = len(FRAME_PREFIX) + PARAMETER_COUNT

# These are zero-based parameter indices inside the 24-byte payload.  The
# names and reserved gaps are Epson's own command-log column order.
PARAMETER_INDEX = {
    "id": 0,
    "color_control_version": 2,
    "xband_data_format_no": 3,
    "screen_kind_text": 4,
    "screen_kind_shape": 5,
    "screen_kind_image": 6,
    "screen_kind_line": 7,
    "color_adjust_text": 9,
    "color_adjust_shape": 10,
    "color_adjust_image": 11,
    "color_adjust_line": 12,
    "brightness": 14,
    "contrast": 15,
    "saturation": 16,
    "cyan": 17,
    "magenta": 18,
    "yellow": 19,
    "input_gamma": 21,
}


@dataclass(frozen=True)
class SetColorControl:
    """Decoded fields of Epson's 24-byte S04 SetColorControl payload."""

    color_control_version: int
    xband_data_format_no: int
    brightness: int
    contrast: int
    saturation: int
    cyan: int
    magenta: int
    yellow: int
    input_gamma: int


def _i8(value: int, name: str) -> int:
    if not -128 <= value <= 127:
        raise ValueError(f"{name} must fit a signed 8-bit driver setting")
    return value & 0xFF


def _u8(value: int, name: str) -> int:
    if not 0 <= value <= 255:
        raise ValueError(f"{name} must fit an unsigned byte")
    return value


def _u16(value: int, name: str) -> bytes:
    if not 0 <= value <= 0xFFFF:
        raise ValueError(f"{name} must fit an unsigned 16-bit value")
    return value.to_bytes(2, "big")


def _cmy_slider(value: int, name: str) -> int:
    """Validate the installed driver's documented CMY UI range."""
    if not -25 <= value <= 25:
        raise ValueError(f"{name} must be within the observed macOS CMY slider range (-25..25)")
    return value


def build_set_color_control(*, cyan: int = 0, magenta: int = 0,
                            yellow: int = 0, brightness: int = 0,
                            contrast: int = 0, saturation: int = 0,
                            input_gamma: int = 0,
                            color_control_version: int = 1,
                            xband_data_format_no: int = 1) -> bytes:
    """Encode the static driver's S04 ``K`` ColorControl command.

    The driver stores brightness/contrast/saturation as signed bytes.  Its
    CMY setters explicitly negate each signed slider before storing it as an
    unsigned byte, so a +25 Cyan slider becomes byte 231.  The constructor
    initializes the documented version and x-band fields to one; unpopulated
    fields remain zero exactly as in its freshly created command buffer.
    """
    payload = bytearray(PARAMETER_COUNT)
    payload[PARAMETER_INDEX["id"]] = COMMAND_ID
    payload[PARAMETER_INDEX["color_control_version"]] = _u8(
        color_control_version, "color_control_version"
    )
    payload[PARAMETER_INDEX["xband_data_format_no"]] = _u8(
        xband_data_format_no, "xband_data_format_no"
    )
    for name, value in {
        "brightness": brightness,
        "contrast": contrast,
        "saturation": saturation,
    }.items():
        payload[PARAMETER_INDEX[name]] = _i8(value, name)
    for name, value in {"cyan": cyan, "magenta": magenta, "yellow": yellow}.items():
        payload[PARAMETER_INDEX[name]] = (-_cmy_slider(value, name)) & 0xFF
    gamma_index = PARAMETER_INDEX["input_gamma"]
    payload[gamma_index:gamma_index + 2] = _u16(input_gamma, "input_gamma")
    return FRAME_PREFIX + bytes(payload)


def _signed(byte: int) -> int:
    return byte - 256 if byte >= 128 else byte


def decode_set_color_control(frame: bytes) -> SetColorControl:
    """Decode a complete S04 ColorControl frame produced by this command."""
    if len(frame) != FRAME_LENGTH:
        raise ValueError(f"expected {FRAME_LENGTH}-byte frame, got {len(frame)}")
    if not frame.startswith(FRAME_PREFIX):
        raise ValueError("not an ESC/Page S04 24-byte frame with eps{I signature")
    payload = frame[len(FRAME_PREFIX):]
    if payload[PARAMETER_INDEX["id"]] != COMMAND_ID:
        raise ValueError("S04 frame is not the SetColorControl K command")
    gamma_index = PARAMETER_INDEX["input_gamma"]
    return SetColorControl(
        color_control_version=payload[PARAMETER_INDEX["color_control_version"]],
        xband_data_format_no=payload[PARAMETER_INDEX["xband_data_format_no"]],
        brightness=_signed(payload[PARAMETER_INDEX["brightness"]]),
        contrast=_signed(payload[PARAMETER_INDEX["contrast"]]),
        saturation=_signed(payload[PARAMETER_INDEX["saturation"]]),
        cyan=-_signed(payload[PARAMETER_INDEX["cyan"]]),
        magenta=-_signed(payload[PARAMETER_INDEX["magenta"]]),
        yellow=-_signed(payload[PARAMETER_INDEX["yellow"]]),
        input_gamma=int.from_bytes(payload[gamma_index:gamma_index + 2], "big"),
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("emit", "inspect"))
    parser.add_argument("--input", type=Path, help="S04 frame to inspect")
    parser.add_argument("--output", type=Path, help="where an emitted fixture is saved")
    for name in ("cyan", "magenta", "yellow", "brightness", "contrast", "saturation"):
        parser.add_argument(f"--{name}", type=int, default=0)
    parser.add_argument("--input-gamma", type=int, default=0)
    args = parser.parse_args()
    if args.command == "inspect":
        if args.input is None:
            parser.error("inspect requires --input")
        print(json.dumps(asdict(decode_set_color_control(args.input.read_bytes())), sort_keys=True))
        return 0
    frame = build_set_color_control(
        cyan=args.cyan, magenta=args.magenta, yellow=args.yellow,
        brightness=args.brightness, contrast=args.contrast,
        saturation=args.saturation, input_gamma=args.input_gamma,
    )
    if args.output is not None:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(frame)
    print(json.dumps({"bytes": len(frame), "hex": frame.hex(), "fields": asdict(decode_set_color_control(frame)),
                      "output": str(args.output) if args.output else None}, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
