import importlib.util
import sys
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("escpage_s04", ROOT / "tools" / "escpage_s04.py")
escpage_s04 = importlib.util.module_from_spec(spec)
assert spec.loader is not None
sys.modules[spec.name] = escpage_s04
spec.loader.exec_module(escpage_s04)


def test_static_s04_color_control_fixture_matches_recovered_framing_and_offsets():
    frame = escpage_s04.build_set_color_control(cyan=25, magenta=-25, yellow=0)
    assert len(frame) == 32
    assert frame[:8] == b"\x1d24eps{I"
    assert frame[8] == ord("K")
    assert frame[10:12] == b"\x01\x01"
    assert frame[25:28] == bytes((231, 25, 0))


def test_round_trip_preserves_slider_sign_and_signed_tonal_controls():
    frame = escpage_s04.build_set_color_control(
        cyan=-25, magenta=25, yellow=1, brightness=-25, contrast=25,
        saturation=-1, input_gamma=0x1234,
    )
    assert escpage_s04.decode_set_color_control(frame) == escpage_s04.SetColorControl(
        color_control_version=1,
        xband_data_format_no=1,
        brightness=-25,
        contrast=25,
        saturation=-1,
        cyan=-25,
        magenta=25,
        yellow=1,
        input_gamma=0x1234,
    )


def test_rejects_non_s04_or_out_of_range_frames():
    with pytest.raises(ValueError, match="CMY slider range"):
        escpage_s04.build_set_color_control(cyan=26)
    with pytest.raises(ValueError, match="SetColorControl K"):
        escpage_s04.decode_set_color_control(b"\x1d24eps{I" + b"Q" + b"\0" * 23)
