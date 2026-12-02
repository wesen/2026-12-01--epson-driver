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


def test_grayscale_query_evidence_checks_pure_color_converter():
    disassembly = f'''{analysis.GRAYSCALE_QUERY}:
 literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"
 literal pool for: "JKEY_CONVERT_SRC_COLOR"
 literal pool for: "JKEY_CONVERT_DST_COLOR_INFO"
 __ZN13JsonParameter12GetJSONArray
 __ZN13JsonParameter13SetJSONObject
next:
'''
    assert analysis.grayscale_query_evidence(disassembly) == {
        "accepts_packed_rgb_list": True,
        "returns_packed_rgb_map": True,
        "image_and_print_references_absent": True,
    }


def test_grayscale_query_evidence_rejects_image_write():
    disassembly = f'''{analysis.GRAYSCALE_QUERY}:
 literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"
 literal pool for: "JKEY_CONVERT_SRC_COLOR"
 literal pool for: "JKEY_CONVERT_DST_COLOR_INFO"
 __ZN13JsonParameter12GetJSONArray
 __ZN13JsonParameter13SetJSONObject
 WriteDstRawImageToFile
next:
'''
    with pytest.raises(ValueError, match="WriteDstRawImageToFile"):
        analysis.grayscale_query_evidence(disassembly)


def test_vibrant_query_evidence_checks_color_match_path():
    disassembly = f'''{analysis.VIBRANT_QUERY}:
 literal pool for: "JKEY_SRGB_MATCHING"
 literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"
 literal pool for: "JKEY_CONVERT_DST_COLOR_INFO"
 __ZN17ColorMatchManager23CreateColorMatchedImage
 __ZN13JsonParameter13SetJSONObject
next:
'''
    assert analysis.vibrant_query_evidence(disassembly) == {
        "accepts_packed_rgb_list": True,
        "uses_app_color_match_manager": True,
        "image_and_print_references_absent": True,
    }


def test_matching_query_evidence_checks_explicit_icc_inputs():
    disassembly = f'''{analysis.MATCHING_QUERY}:
 literal pool for: "JKEY_CM_OUT_PROFILE_PATH"
 literal pool for: "JKEY_CM_RENDERING_INTENT"
 literal pool for: "JKEY_DIRECT_INTENT"
 literal pool for: "JKEY_SRGB_MATCHING"
 literal pool for: "JKEY_CM_BLACKPOINTREVISION"
 literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"
 literal pool for: "JKEY_CONVERT_DST_COLOR_INFO"
 __ZN17ColorMatchManager23CreateColorMatchedImage
next:
'''
    assert analysis.matching_query_evidence(disassembly) == {
        "accepts_explicit_icc_and_intents": True,
        "accepts_packed_rgb_list": True,
        "image_and_print_references_absent": True,
    }


def test_abwp_query_evidence_recovers_live_named_value_object():
    query = f'''{analysis.ABWP_QUERY}:
literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"
literal pool for: "JKEY_CONVERT_SRC_COLOR"
bl\t__ZN11ColorChange23GetAppliedABWPColorImplER13JsonParameterRKiRi
next:
{analysis.ABWP_INFO}:
'''
    keys = ("JKEY_ABWP_VALUE", "JKEY_ABWP_CIRCLE_X", "JKEY_ABWP_CIRCLE_Y", "JKEY_ABWP_GAMMA", "JKEY_ABWP_BRIGHTNESS", "JKEY_ABWP_CONTRAST", "JKEY_ABWP_SHADOW", "JKEY_ABWP_HIGHLIGHT", "JKEY_ABWP_MAX_OD", "JKEY_ABWP_HIGHLIGHT_POINT")
    disassembly = query + "\n".join(f'literal pool for: "{key}"' for key in keys) + "\nnext:\n"
    assert analysis.abwp_query_evidence(disassembly) == {"accepts_packed_rgb_list": True, "accepts_named_abwp_value_object": True}


def test_vibrant_image_evidence_recovers_apf_context_and_local_output():
    lines = (
        'literal pool for: "JKEY_RAW_IMAGE_WIDTH"',
        'literal pool for: "JKEY_RAW_IMAGE_HEIGHT"',
        'literal pool for: "JKEY_PAGE_COLOR_TYPE"',
        'literal pool for: "JKEY_SRGB_MATCHING"',
        'literal pool for: "JKEY_ORIGINAL_IMAGE_PATH"',
        'literal pool for: "JKEY_PRINTER_QUEUE_NAME"',
        'literal pool for: "JKEY_EXIF_JSON_PATH"',
        "callq\\t__ZN11ColorChange17CreateSrcImageRep",
        "callq\\t__ZN11ColorChange24GetEmbededICCProfilePath",
        "callq\\t__ZN17ColorMatchManager36DetemineCMMSettingsWithApfForPreview",
        "callq\\t__ZN17ColorMatchManager19CheckEnableProfiles",
        "callq\\t__ZN12CacheUtility19GetApfCacheFilePath",
        "callq\\t__ZN17ColorMatchManager14CreateAPFImage",
        "callq\\t__ZN11ColorChange22WriteDstRawImageToFile",
    )
    disassembly = f"{analysis.VIBRANT_IMAGE_UPDATE}:\n" + "\n".join(lines) + "\nnext:\n"
    assert analysis.vibrant_image_evidence(disassembly) == {
        "shared_film_vibrant_image_handler": True,
        "requires_original_queue_and_exif_context": True,
        "derives_apf_cache_path": True,
        "uses_embedded_profile_and_apf_color_management": True,
        "writes_local_destination_raw_image": True,
    }


def test_vibrant_image_evidence_rejects_missing_apf_cache_builder():
    disassembly = f"{analysis.VIBRANT_IMAGE_UPDATE}:\n"
    with pytest.raises(ValueError, match="Film/Vibrant"):
        analysis.vibrant_image_evidence(disassembly)
