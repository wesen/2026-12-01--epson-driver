"""Unit tests for the pure signature checks in script 30."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/30-analyze-epl-native-bridge.py"
SPEC = importlib.util.spec_from_file_location("epl_native_bridge", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def test_bridge_evidence_recovers_app_to_pic_boundary():
    disassembly = f"""{analysis.QUALITY_SETTER}:
 callq\t{analysis.QUALITY_SELECTOR}
 movq\t%rax, 0x3c0(%rbx)
 movb\t$0x1, 0x3c8(%rbx)
next:
{analysis.QUALITY_SELECTOR}:
 callq\t__ZN4EPPI23PrinterSettingRangeInfoC2ERKS0_
 callq\t_floor
 movl\t$0x1, %r13d
next:
{analysis.MEDIA_SETTER}:
 cvttsd2si\t(%rax), %rax
 movq\t%rax, 0x348(%rdx)
 movb\t$0x1, 0x350(%rdx)
next:
{analysis.INK_SETTER}:
 cvttsd2si\t0xe0(%rsi), %rax
 movq\t%rax, 0x2d0(%rdx)
 movb\t$0x1, 0x2d8(%rdx)
next:
"""
    assert analysis.bridge_evidence(disassembly) == {
        "media": {"app_value_converted_to_pic_data": True},
        "ink": {"app_value_converted_to_pic_data": True},
        "quality": {
            "resolved_through_current_printer_range": True,
            "selected_value_passed_to_pic_data": True,
        },
    }


def test_bridge_evidence_rejects_missing_quality_range_lookup():
    disassembly = f"""{analysis.QUALITY_SETTER}:
 callq\t{analysis.QUALITY_SELECTOR}
 movq\t%rax, 0x3c0(%rbx)
 movb\t$0x1, 0x3c8(%rbx)
next:
{analysis.QUALITY_SELECTOR}:
 movl\t$0x1, %r13d
next:
{analysis.MEDIA_SETTER}:
 cvttsd2si\t(%rax), %rax
 movq\t%rax, 0x348(%rdx)
 movb\t$0x1, 0x350(%rdx)
next:
{analysis.INK_SETTER}:
 cvttsd2si\t0xe0(%rsi), %rax
 movq\t%rax, 0x2d0(%rdx)
 movb\t$0x1, 0x2d8(%rdx)
next:
"""
    with pytest.raises(ValueError, match="quality_selector"):
        analysis.bridge_evidence(disassembly)


def test_media_query_evidence_requires_only_file_oriented_components():
    disassembly = f'''{analysis.MEDIA_QUERY}:
 leaq\t... ## literal pool for: "JKEY_PRINTER_PIC_FOLDER"
 leaq\t... ## literal pool for: "JKEY_PRINTER_QUEUE_NAME"
 leaq\t... ## literal pool for: "JKEY_PRINTER_MEDIA_ID"
 callq\t__ZN15ParameterSetter17SetMediaParameter
 leaq\t... ## literal pool for: "JKEY_PRINTER_JSON_PATH"
 callq\t__ZN13JsonParameter11WriteToFile
next:
'''
    assert analysis.media_query_evidence(disassembly) == {
        "requires_pic_folder_queue_and_media": True,
        "writes_media_parameters_to_caller_json_path": True,
        "print_page_reference_absent": True,
    }


def test_media_query_evidence_rejects_print_page_reference():
    disassembly = f'''{analysis.MEDIA_QUERY}:
 literal pool for: "JKEY_PRINTER_PIC_FOLDER"
 literal pool for: "JKEY_PRINTER_QUEUE_NAME"
 literal pool for: "JKEY_PRINTER_MEDIA_ID"
 __ZN15ParameterSetter17SetMediaParameter
 literal pool for: "JKEY_PRINTER_JSON_PATH"
 __ZN13JsonParameter11WriteToFile
 PrintPage
next:
'''
    with pytest.raises(ValueError, match="PrintPage"):
        analysis.media_query_evidence(disassembly)
