from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "tools/epl_color_render.py"
SPEC = importlib.util.spec_from_file_location("epl_color_render", SCRIPT)
assert SPEC and SPEC.loader
render = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(render)


def args(**values):
    defaults = {
        "mode": "direct", "srgb_matching": False, "printer_queue": "EPSON_ET_8550_Series",
        "direct_intent": 0, "output_profile": None, "rendering_intent": 0,
        "blackpoint_revision": True,
    }
    return argparse.Namespace(**(defaults | values))


def make_request(mode="direct", **values):
    return render.update_request(
        args(mode=mode, **values), Path("/tmp/input.png"), Path("/tmp/color.raw"),
        Path("/tmp/gray.raw"), Path("/tmp/info.json"), Path("/tmp/dst.raw"), 10, 20,
    )


def test_direct_request_matches_color_settings_vo():
    operation, request = make_request(direct_intent=2)
    assert operation == "UpdateDirectColor"
    assert request["JKEY_PAGE_COLOR_TYPE"] == 0
    assert request["JKEY_DIRECT_INTENT"] == 2
    assert request["JKEY_ORIGINAL_IMAGE_PATH"] == "/tmp/input.png"
    assert request["JKEY_COLOR_RAW_IMAGE_PATH"] == "/tmp/color.raw"
    assert request["JKEY_GRAY_RAW_IMAGE_PATH"] == "/tmp/gray.raw"
    assert request["JKEY_EXIF_JSON_PATH"] == "/tmp/info.json"


@pytest.mark.parametrize(("mode", "operation", "color_type"), [
    ("grayscale", "UpdateGrayscale", 1),
    ("film", "UpdateVibrant", 4),
    ("vibrant", "UpdateVibrant", 5),
])
def test_non_matching_requests_have_epl_operation_and_type(mode, operation, color_type):
    actual_operation, request = make_request(mode)
    assert actual_operation == operation
    assert request["JKEY_PAGE_COLOR_TYPE"] == color_type
    assert request["JKEY_SRGB_MATCHING"] is False


def test_matching_request_requires_profile_and_passes_air_values(tmp_path):
    with pytest.raises(ValueError, match="output-profile"):
        make_request("matching")
    profile = tmp_path / "output.icc"
    profile.write_bytes(b"icc")
    operation, request = make_request("matching", output_profile=profile, rendering_intent=2, blackpoint_revision=False)
    assert operation == "UpdateCMM"
    assert request["JKEY_PAGE_COLOR_TYPE"] == 3
    assert request["JKEY_CM_OUT_PROFILE_PATH"] == str(profile.resolve())
    assert request["JKEY_CM_RENDERING_INTENT"] == 2
    assert request["JKEY_CM_BLACKPOINTREVISION"] is False
