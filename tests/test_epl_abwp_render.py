"""Tests for the local Epson Print Layout Advanced B&W image renderer."""

from __future__ import annotations

import importlib.util
from argparse import Namespace
from pathlib import Path

from PIL import Image


SCRIPT = Path(__file__).parents[1] / "tools/epl_abwp_render.py"
SPEC = importlib.util.spec_from_file_location("epl_abwp_render", SCRIPT)
assert SPEC and SPEC.loader
renderer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(renderer)


def test_abwp_values_match_the_air_frontend_schema():
    args = Namespace(
        abwp_circle_x=1, abwp_circle_y=-1, abwp_gamma=220,
        abwp_brightness=10, abwp_contrast=2, abwp_shadow=-3,
        abwp_highlight=4, abwp_max_od=5, abwp_highlight_point=1,
        abwp_color_toning=2,
    )
    assert renderer.abwp_values(args) == {
        "JKEY_ABWP_CIRCLE_X": 1, "JKEY_ABWP_CIRCLE_Y": -1,
        "JKEY_ABWP_GAMMA": 220, "JKEY_ABWP_BRIGHTNESS": 10,
        "JKEY_ABWP_CONTRAST": 2, "JKEY_ABWP_SHADOW": -3,
        "JKEY_ABWP_HIGHLIGHT": 4, "JKEY_ABWP_MAX_OD": 5,
        "JKEY_ABWP_HIGHLIGHT_POINT": 1, "JKEY_ABWP_COLORTONING": 2,
    }


def test_image_from_argb_preserves_channel_order(tmp_path: Path):
    raw = tmp_path / "sample.raw"
    raw.write_bytes(bytes((0x80, 0x11, 0x22, 0x33, 0xFF, 0x44, 0x55, 0x66)))
    assert list(renderer.image_from_argb(raw, 2, 1).getdata()) == [
        (0x11, 0x22, 0x33, 0x80), (0x44, 0x55, 0x66, 0xFF),
    ]


def test_save_image_converts_jpeg_to_rgb(tmp_path: Path):
    output = tmp_path / "result.jpg"
    renderer.save_image(Image.new("RGBA", (1, 1), (20, 30, 40, 128)), output)
    with Image.open(output) as rendered:
        assert rendered.mode == "RGB"
        assert rendered.size == (1, 1)
