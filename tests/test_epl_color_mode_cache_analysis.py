"""Tests for the pure Print Layout color-mode cache differential reader."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/34-analyze-epl-color-mode-cache.py"
SPEC = importlib.util.spec_from_file_location("epl_color_mode_cache", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def snapshot(value: int) -> dict[str, object]:
    return {analysis.CURRENT_SETTINGS_KEY: {analysis.COLOR_TYPE_KEY: value}}


def test_read_color_type_extracts_persisted_enum(tmp_path: Path):
    path = tmp_path / "picInfo.json"
    path.write_text(json.dumps(snapshot(3)))
    assert analysis.read_color_type(path) == 3


def test_read_color_type_requires_current_settings_and_integer(tmp_path: Path):
    path = tmp_path / "picInfo.json"
    path.write_text(json.dumps({analysis.CURRENT_SETTINGS_KEY: {analysis.COLOR_TYPE_KEY: "3"}}))
    with pytest.raises(ValueError, match="integer"):
        analysis.read_color_type(path)


def test_mode_evidence_preserves_the_three_ui_choices():
    assert analysis.mode_evidence(0, 2, 3) == {
        "printer_manages_color": 0,
        "advanced_black_and_white_photo": 2,
        "use_icc_profile": 3,
    }


def test_mode_evidence_rejects_collapsed_differential():
    with pytest.raises(ValueError, match="not distinct"):
        analysis.mode_evidence(0, 0, 3)


def test_identical_bytes_reports_unchanged_live_control_snapshots(tmp_path: Path):
    before = tmp_path / "before.json"
    after = tmp_path / "after.json"
    before.write_text('{"same": true}\n')
    after.write_text('{"same": true}\n')
    assert analysis.identical_bytes(before, after) is True
    after.write_text('{"same": false}\n')
    assert analysis.identical_bytes(before, after) is False
