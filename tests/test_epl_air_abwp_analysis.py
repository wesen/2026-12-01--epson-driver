"""Tests for the Epson Print Layout AIR ABW source checks."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/35-analyze-epl-air-abwp.py"
SPEC = importlib.util.spec_from_file_location("epl_air_abwp", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def source_fixture() -> tuple[str, str]:
    values = {
        "CircleX": 0, "CircleY": 0, "Gamma": 220, "Brightness": 0,
        "Contrast": 0, "Shadow": 0, "Highlight": 0, "MaxOd": 0,
        "HighlightPoint": 0, "ColorToning": 1,
    }
    abwp = "\n".join(f"private var m_{name}:int = {value};" for name, value in values.items())
    abwp += "\n" + "\n".join(
        f"abwpVal[NativeProcDefine.{key}]" for key in analysis.EXPECTED_DEFAULTS
    )
    lut = "\n".join((
        "NativeProcDefine.IMAGE_FUNC_GET_ABWPCOLOR",
        "param[NativeProcDefine.JKEY_CONVERT_SRC_COLOR_LIST]",
        "param[NativeProcDefine.JKEY_SRGB_MATCHING] = ImageVO.sRGBMatching",
        "param[NativeProcDefine.JKEY_PRINTER_QUEUE_NAME] = _printerProxy.currentPrinter.queueName",
    ))
    return abwp, lut


def test_evidence_recovers_epl_defaults_and_runtime_context():
    abwp, lut = source_fixture()
    assert analysis.evidence_from_sources(abwp, lut) == {
        "abwp_value_defaults": analysis.EXPECTED_DEFAULTS,
        "query_accepts_packed_rgb_list": True,
        "query_requires_printer_queue_context": True,
        "query_supplies_srgb_matching_context": True,
    }


def test_evidence_rejects_missing_queue_context():
    abwp, lut = source_fixture()
    with pytest.raises(ValueError, match="QUEUE_NAME"):
        analysis.evidence_from_sources(abwp, lut.replace("param[NativeProcDefine.JKEY_PRINTER_QUEUE_NAME] = _printerProxy.currentPrinter.queueName", ""))
