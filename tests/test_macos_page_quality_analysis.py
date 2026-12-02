"""Unit tests for the pure parsing rules in script 27."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/27-analyze-et8550-page-quality.py"
SPEC = importlib.util.spec_from_file_location("page_quality_analysis", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def test_setter_evidence_recovers_expected_setting_parameter_and_encoding():
    definition = analysis.SETTERS["print_duty"]
    disassembly = """__ZN17CESCPRPageQuality12SetPrintDutyEv:
   a8104:\te1 2e 35 10\tadr\tx1, #435676 ; Objc cfstring ref: @\"PrintDensity\"
   a811c:\te2 33 c0 39\tldrsb\tw2, [sp, #0xc]
   a8124:\te1 01 80 52\tmov\tw1, #0xf
next_symbol:
"""
    assert analysis.setter_evidence(disassembly, definition) == {
        "setting": "PrintDensity", "parameter_id": 15,
        "payload_offset": 5, "encoding": "i8",
    }


def test_setter_evidence_rejects_an_unexpected_machine_instruction():
    definition = analysis.SETTERS["lut"]
    disassembly = """__ZN17CESCPRPageQuality6SetLUTEv:
   a7fc4:\te1 b9 34 10\tadr\tx1, #431932 ; Objc cfstring ref: @\"HalftoneIntent\"
   a7fdc:\te2 33 40 39\tldrsb\tw2, [sp, #0xc]
   a7fe4:\t81 01 80 52\tmov\tw1, #0xc
next_symbol:
"""
    with pytest.raises(ValueError, match="incomplete setter evidence"):
        analysis.setter_evidence(disassembly, definition)
