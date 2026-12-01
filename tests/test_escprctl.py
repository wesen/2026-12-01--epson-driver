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
