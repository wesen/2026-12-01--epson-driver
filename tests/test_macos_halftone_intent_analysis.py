"""Unit tests for script 28's PPD and product-table parsers."""

from __future__ import annotations

import importlib.util
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/28-analyze-et8550-halftone-intent.py"
SPEC = importlib.util.spec_from_file_location("halftone_intent_analysis", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def test_ppd_choices_preserves_numeric_values_and_decodes_dot_escapes():
    ppd = '*EPIJ_Gamm 0/2<2E>2: ""\n*EPIJ_Gamm 1/1<2E>8: ""\n'
    assert analysis.ppd_choices(ppd, "EPIJ_Gamm") == {"0": "2.2", "1": "1.8"}


def test_halftone_rules_keeps_conditional_mapping_and_ignores_incomplete_entries():
    table = {"HT_Intent": {"ConvertTable": [
        {"MatchingParam": {"ERGB": 1, "MediaID": 0},
         "ConvertParam": {"SetParam": {"HalftoneIntent": 6, "HalftoneGamma": 180}}},
        {"MatchingParam": {"MediaID": 0}, "ConvertParam": {"SetParam": {"Other": 1}}},
        {"ConvertParam": {"SetParam": {"HalftoneIntent": 99}}},
    ]}}
    assert analysis.halftone_rules(table) == [{
        "index": 0, "when": {"ERGB": 1, "MediaID": 0},
        "sets": {"HalftoneIntent": 6, "HalftoneGamma": 180},
    }]
