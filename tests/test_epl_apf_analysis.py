from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/36-analyze-epl-apf.py"
SPEC = importlib.util.spec_from_file_location("epl_apf", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def test_ppd_apf_metadata_reads_version_and_selected_framework():
    assert analysis.ppd_apf_metadata('*EPIJAPFVersion: "19"\n*EPIJAPFFrameworkName: "ECXVp.framework"\n') == {
        "EPIJAPFVersion": "19", "EPIJAPFFrameworkName": "ECXVp.framework",
    }


def test_ppd_apf_metadata_rejects_partial_metadata():
    with pytest.raises(ValueError, match="FrameworkName"):
        analysis.ppd_apf_metadata('*EPIJAPFVersion: "19"\n')


def test_framework_evidence_requires_public_photo_lifecycle():
    symbols = "\n".join(f"0000 T {symbol}" for symbol in analysis.REQUIRED_PHOTO_EXPORTS)
    result = analysis.framework_evidence(symbols)
    assert result["photo_api_lifecycle_exported"] is True
    assert result["lifecycle"] == [symbol.removeprefix("_Photo") for symbol in analysis.REQUIRED_PHOTO_EXPORTS]


def test_framework_evidence_rejects_missing_processor_entrypoint():
    with pytest.raises(ValueError, match="PhotoDoEnhance"):
        analysis.framework_evidence("\n".join(
            symbol for symbol in analysis.REQUIRED_PHOTO_EXPORTS if symbol != "_PhotoDoEnhance"
        ))
