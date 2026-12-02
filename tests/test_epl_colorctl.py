"""Pure helpers for Epson Print Layout's guarded color converters."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "tools/epl_colorctl.py"
SPEC = importlib.util.spec_from_file_location("epl_colorctl", SCRIPT)
assert SPEC and SPEC.loader
colorctl = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(colorctl)


def test_rgb_parser_and_request_use_packed_rgb_values():
    assert colorctl.parse_rgb("#FF0000") == 0xFF0000
    assert colorctl.parse_rgb("00ff1c") == 0x00FF1C
    assert colorctl.packed_hex(0x4C4C4C) == "#4C4C4C"
    request = colorctl.request_for([0xFF0000, 0x00FF00], "grayscale")
    assert request == {"JKEY_CONVERT_SRC_COLOR_LIST": [
        {"JKEY_CONVERT_SRC_COLOR": 0xFF0000}, {"JKEY_CONVERT_SRC_COLOR": 0x00FF00},
    ]}
    assert colorctl.stdin_for("grayscale", request).decode().startswith("GetAppliedGrayScale,")
    assert "PrintPage" not in colorctl.stdin_for("grayscale", request).decode()


def test_vibrant_request_explicitly_uses_app_default_srgb_switch():
    request = colorctl.request_for([0xFF0000], "vibrant")
    assert request["JKEY_SRGB_MATCHING"] is False
    assert colorctl.stdin_for("vibrant", request).decode().startswith("GetAppliedVibrantColor,")


def test_abwp_request_uses_epl_defaults_and_required_runtime_context():
    with pytest.raises(ValueError, match="printer-queue"):
        colorctl.request_for([0xFF0000], "abwp")
    request = colorctl.request_for([0xFF0000], "abwp", printer_queue="EPSON_ET_8550_Series")
    assert request["JKEY_PRINTER_QUEUE_NAME"] == "EPSON_ET_8550_Series"
    assert request["JKEY_SRGB_MATCHING"] is False
    assert request["JKEY_ABWP_VALUE"] == colorctl.DEFAULT_ABWP_VALUES
    assert colorctl.stdin_for("abwp", request).decode().startswith("GetAppliedABWPColor,")


def test_matching_request_requires_profile_and_preserves_color_options():
    with pytest.raises(ValueError, match="output-profile"):
        colorctl.request_for([0xFF0000], "matching")
    request = colorctl.request_for([0xFF0000], "matching", "/tmp/epson.icc", 1, 2, True, True)
    assert request["JKEY_CM_OUT_PROFILE_PATH"] == "/tmp/epson.icc"
    assert request["JKEY_CM_RENDERING_INTENT"] == 1
    assert request["JKEY_DIRECT_INTENT"] == 2
    assert request["JKEY_SRGB_MATCHING"] is True
    assert request["JKEY_CM_BLACKPOINTREVISION"] is True
    assert colorctl.stdin_for("matching", request).decode().startswith("GetAppliedMatchingColor,")


@pytest.mark.parametrize("value", ["", "ABC", "ABCDEG", "1234567"])
def test_rgb_parser_rejects_invalid_values(value: str):
    with pytest.raises(ValueError):
        colorctl.parse_rgb(value)


def test_reply_decoder_requires_successful_color_map():
    reply = colorctl.decode_reply(b'%7B%22JKEY_CONVERT_DST_COLOR_INFO%22%3A%7B%2216711680%22%3A5000268%7D%2C%22RESULT_KEY%22%3A0%7D')
    assert reply == {"16711680": 5000268}
    with pytest.raises(ValueError, match="failed"):
        colorctl.decode_reply(b'%7B%22RESULT_KEY%22%3A67108864%7D')
