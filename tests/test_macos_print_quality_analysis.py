"""Unit tests for the pure parsing rules in script 29."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/29-analyze-et8550-print-quality.py"
SPEC = importlib.util.spec_from_file_location("print_quality_analysis", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def test_setter_evidence_recovers_selected_color_mono_mapping_shape():
    definition = analysis.SETTERS["color_mono"]
    disassembly = """__ZN18CESCPRPrintQuality8SetColorEv:
   a8ce8:\tc1 4f 34 10\tadr\tx1, #428536 ; Objc cfstring ref: @\"ColorID\"
   a8d04:\t08 01 00 34\tcbz\tw8, 0xa8d24
   a8d08:\t1f 0d 00 71\tcmp\tw8, #0x3
   a8d1c:\t02 00 80 52\tmov\tw2, #0x0
   a8d24:\t22 00 80 52\tmov\tw2, #0x1
   a8d2c:\t81 01 80 52\tmov\tw1, #0xc
next_symbol:
"""
    assert analysis.setter_evidence(disassembly, definition) == {
        "settings": ("ColorID",),
        "parameter_id": 12,
        "payload_offset": 2,
        "encoding": "u8",
    }


def test_setter_evidence_rejects_unexpected_parameter_id():
    definition = analysis.SETTERS["print_quality"]
    disassembly = """__ZN18CESCPRPrintQuality15SetPrintQualityEv:
   a8c48:\tc1 cf 34 10\tadr\tx1, #432632 ; Objc cfstring ref: @\"PrintQuality\"
   a8c60:\te2 33 40 39\tldrb\tw2, [sp, #0xc]
   a8c68:\t61 01 80 52\tmov\tw1, #0xc
next_symbol:
"""
    with pytest.raises(ValueError, match="different parameter ID"):
        analysis.setter_evidence(disassembly, definition)
