import importlib.util
import sys
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("escprctl", ROOT / "tools" / "escprctl.py")
escprctl = importlib.util.module_from_spec(spec)
assert spec.loader is not None
sys.modules[spec.name] = escprctl
spec.loader.exec_module(escprctl)


def stream(payload: bytes = b"\x05\x02\x00\x00\x00\x00\x03\x00\x00") -> bytes:
    return b"EJL" + escprctl.QUALITY_HEADER + payload + b"raster-data"


def test_quality_record_decodes_observed_signed_control_layout():
    record = escprctl.quality_record(stream(b"\x05\x02\x00\xe7\x19\x00\x03\x00\x00"))
    assert record.media_type_id == 5
    assert record.print_quality == 2
    assert record.brightness == -25
    assert record.contrast == 25
    assert record.saturation == 0


def test_patch_quality_changes_only_requested_wire_bytes():
    source = stream()
    patched = escprctl.patch_quality(source, brightness=-25, saturation=25)
    changes = [(index, old, new) for index, (old, new) in enumerate(zip(source, patched)) if old != new]
    payload = source.index(escprctl.QUALITY_HEADER) + len(escprctl.QUALITY_HEADER)
    assert changes == [(payload + 3, 0, 231), (payload + 5, 0, 25)]
    assert escprctl.quality_record(patched).brightness == -25
    assert escprctl.quality_record(patched).saturation == 25


def test_quality_record_rejects_missing_or_ambiguous_headers():
    with pytest.raises(ValueError, match="not found"):
        escprctl.quality_record(b"no ESC/P-R2 record")
    with pytest.raises(ValueError, match="ambiguous"):
        escprctl.quality_record(stream() + escprctl.QUALITY_HEADER + b"\0" * 9)


def test_patch_quality_rejects_unobserved_range_and_empty_request():
    with pytest.raises(ValueError, match="at least one"):
        escprctl.patch_quality(stream())
    with pytest.raises(ValueError, match="between -50 and 50"):
        escprctl.patch_quality(stream(), contrast=51)


def test_page_quality_records_decode_cmy_candidates_without_patching_them():
    payload = bytes((0, 3, 4, 0, 220, 0, 231, 25, 0, 10, 20, 30))
    data = b"prefix" + escprctl.PAGE_QUALITY_HEADER + payload + b"suffix"
    assert escprctl.page_quality_records(data) == [
        escprctl.PageQualityRecord(
            offset=6,
            color_mono=0,
            color_plane=3,
            lut=4,
            gamma_correct=220,
            print_duty=0,
            brightness=-25,
            contrast=25,
            saturation=0,
            r_adjustment=10,
            g_adjustment=20,
            b_adjustment=30,
        )
    ]


def test_page_quality_records_reject_truncated_frame():
    with pytest.raises(ValueError, match="truncated p-setq payload"):
        escprctl.page_quality_records(escprctl.PAGE_QUALITY_HEADER + b"\0" * 11)


def test_patch_page_quality_encodes_confirmed_macos_adjustment_bytes_for_each_page():
    payload = bytes((0, 3, 4, 0, 220, 0, 0, 0, 0, 0, 0, 0))
    source = escprctl.PAGE_QUALITY_HEADER + payload + b"page" + escprctl.PAGE_QUALITY_HEADER + payload
    patched = escprctl.patch_page_quality(
        source, lut=12, gamma_correct=220, print_duty=-10,
        brightness=25, contrast=-25, saturation=0,
        cyan=25, magenta=-25, yellow=0,
    )
    records = escprctl.page_quality_records(patched)
    assert [(record.lut, record.gamma_correct, record.print_duty,
             record.brightness, record.contrast, record.saturation,
             record.r_adjustment, record.g_adjustment, record.b_adjustment) for record in records] == [
        (12, 220, -10, 25, -25, 0, 231, 25, 0),
        (12, 220, -10, 25, -25, 0, 231, 25, 0),
    ]


def test_patch_page_quality_rejects_missing_record_and_out_of_range_slider():
    with pytest.raises(ValueError, match="p-setq record not found"):
        escprctl.patch_page_quality(b"no frame", cyan=0)
    with pytest.raises(ValueError, match="between -25 and 25"):
        escprctl.patch_page_quality(escprctl.PAGE_QUALITY_HEADER + b"\0" * 12, brightness=26)
    with pytest.raises(ValueError, match="unsigned 16-bit"):
        escprctl.patch_page_quality(escprctl.PAGE_QUALITY_HEADER + b"\0" * 12, gamma_correct=2 ** 16)


def test_abwp_records_and_patching_use_selected_serializer_layout():
    payload = (
        (-10).to_bytes(4, "big", signed=True) + 20 .to_bytes(4, "big", signed=True)
        + (220).to_bytes(4, "big") + (-5).to_bytes(4, "big", signed=True)
        + (6).to_bytes(4, "big", signed=True) + (-7).to_bytes(4, "big", signed=True)
        + (8).to_bytes(4, "big", signed=True) + (-9).to_bytes(4, "big", signed=True)
        + (2).to_bytes(4, "big")
    )
    source = b"x" + escprctl.ABWP_HEADER + payload + b"y"
    record = escprctl.abwp_records(source)[0]
    assert (record.circle_x, record.circle_y, record.gamma, record.shadow_tonality,
            record.highlight_tonality, record.max_optical_density) == (-10, 20, 220, -7, 8, -9)
    patched = escprctl.patch_abwp(source, shadow_tonality=25, highlight_tonality=-25, max_optical_density=50)
    result = escprctl.abwp_records(patched)[0]
    assert (result.shadow_tonality, result.highlight_tonality, result.max_optical_density) == (25, -25, 50)
    assert result.circle_x == -10 and result.gamma == 220


def test_abwp_rejects_missing_truncated_and_out_of_range_records():
    with pytest.raises(ValueError, match="q-setb record not found"):
        escprctl.patch_abwp(b"no frame", shadow_tonality=0)
    with pytest.raises(ValueError, match="truncated q-setb"):
        escprctl.abwp_records(escprctl.ABWP_HEADER + b"\0" * 35)
    with pytest.raises(ValueError, match="signed 32-bit"):
        escprctl.patch_abwp(escprctl.ABWP_HEADER + b"\0" * 36, shadow_tonality=2 ** 31)


@pytest.mark.parametrize('tone,gamma', [(0, 240), (1, 220), (2, 200), (3, 180), (4, 160)])
def test_abwp_tone_updates_only_gamma_in_each_existing_record(tone, gamma):
    frame = escprctl.ABWP_HEADER + bytes(range(36))
    original = b'prefix' + frame + b'between' + frame + b'end'
    patched = escprctl.patch_abwp(original, tone=tone)
    records = escprctl.abwp_records(patched)
    assert [record.gamma for record in records] == [gamma, gamma]
    expected = bytearray(original)
    for record in records:
        start = record.offset + len(escprctl.ABWP_HEADER) + 8
        expected[start:start + 4] = gamma.to_bytes(4, 'big')
    assert patched == bytes(expected)


def test_abwp_tone_rejects_invalid_choice_and_missing_frame():
    with pytest.raises(ValueError, match='between 0 and 4'):
        escprctl.patch_abwp(escprctl.ABWP_HEADER + b'\0' * 36, tone=5)
    with pytest.raises(ValueError, match='q-setb record not found'):
        escprctl.patch_abwp(b'no frame', tone=0)


@pytest.mark.parametrize('gamma', [160, 180, 200, 220, 240])
def test_abwp_app_gamma_writes_same_recovered_value(gamma):
    source = escprctl.ABWP_HEADER + b'\0' * 36
    assert escprctl.abwp_records(escprctl.patch_abwp(source, gamma=gamma))[0].gamma == gamma


def test_abwp_gamma_rejects_unknown_and_duplicate_choices():
    source = escprctl.ABWP_HEADER + b'\0' * 36
    with pytest.raises(ValueError, match='app gamma must be'):
        escprctl.patch_abwp(source, gamma=221)
    with pytest.raises(ValueError, match='either'):
        escprctl.patch_abwp(source, tone=1, gamma=220)


def test_abwp_brightness_contrast_keep_other_fields_and_validate_range():
    source = b'pre' + escprctl.ABWP_HEADER + bytes(range(36)) + b'post'
    result = escprctl.patch_abwp(source, brightness=-25, contrast=25)
    record = escprctl.abwp_records(result)[0]
    assert (record.brightness, record.contrast) == (-25, 25)
    expected = bytearray(source)
    start = 3 + len(escprctl.ABWP_HEADER)
    expected[start + 12:start + 16] = (-25).to_bytes(4, 'big', signed=True)
    expected[start + 16:start + 20] = (25).to_bytes(4, 'big', signed=True)
    assert result == bytes(expected)
    with pytest.raises(ValueError, match='between -25 and 25'):
        escprctl.patch_abwp(source, brightness=26)
