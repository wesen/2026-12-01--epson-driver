#!/usr/bin/env python3
"""Verify Epson Print Layout's selected app-to-PIC print-setting bridge.

The installed Print Layout bundle contains an x86_64 ``NativeEngine`` that
runs through Rosetta on this host.  This read-only verifier checks the code
path that converts the app's media, ink, and quality settings into Epson PIC
data before print submission.  It does not launch Print Layout, create a
print session, modify a setting, or contact a printer.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path


DEFAULT_ENGINE = Path(
    "/Applications/Epson Software/Epson Print Layout.app/Contents/Resources/"
    "NativeApps/Mac/NativeEngine.app/Contents/MacOS/NativeEngine"
)
QUALITY_SETTER = "__ZN25CPICPrinterSettingWrapper27SetQualityParamToPICDataInfERKN4EPPI25CurrentPrinterSettingInfoEP11PIC_DATAINF"
QUALITY_SELECTOR = "__ZN25PrintSettingCacheAccessor14PrintQualityIDEv"
MEDIA_SETTER = "__ZN25CPICPrinterSettingWrapper25SetMediaParamToPICDataInfERKN4EPPI25CurrentPrinterSettingInfoEP11PIC_DATAINF"
INK_SETTER = "__ZN25CPICPrinterSettingWrapper23SetInkParamToPICDataInfERKN4EPPI25CurrentPrinterSettingInfoEP11PIC_DATAINF"
MEDIA_QUERY = "__ZN12PrintSetting13GetMediaParamER13JsonParameter"
GRAYSCALE_QUERY = "__ZN11ColorChange19GetAppliedGrayScaleER13JsonParameter"
VIBRANT_QUERY = "__ZN11ColorChange22GetAppliedVibrantColorER13JsonParameter"
MATCHING_QUERY = "__ZN11ColorChange23GetAppliedMatchingColorER13JsonParameter"
ABWP_QUERY = "__ZN11ColorChange19GetAppliedABWPColorER13JsonParameter"
ABWP_INFO = "__ZN11ColorChange16GetABWPColorInfoER13JsonParameterP13AbwpColorInfo"
VIBRANT_IMAGE_UPDATE = "__ZN11ColorChange13UpdateVibrantER13JsonParameter"


def function_body(disassembly: str, symbol: str) -> str:
    match = re.search(
        rf"^{re.escape(symbol)}:\n(.*?)(?=^__[A-Za-z0-9_].*:\n|\Z)",
        disassembly,
        re.MULTILINE | re.DOTALL,
    )
    if match is None:
        raise ValueError(f"symbol not found in NativeEngine disassembly: {symbol}")
    return match.group(0)


def bridge_evidence(disassembly: str) -> dict[str, object]:
    """Return only facts established by the x86_64 setter signatures."""
    quality = function_body(disassembly, QUALITY_SETTER)
    selector = function_body(disassembly, QUALITY_SELECTOR)
    media = function_body(disassembly, MEDIA_SETTER)
    ink = function_body(disassembly, INK_SETTER)
    quality_required = (
        "__ZN25PrintSettingCacheAccessor14PrintQualityIDEv",
        "movq\t%rax, 0x3c0(%rbx)",
        "movb\t$0x1, 0x3c8(%rbx)",
    )
    selector_required = (
        "__ZN4EPPI23PrinterSettingRangeInfoC2ERKS0_",
        "floor",
        "movl\t$0x1, %r13d",
    )
    media_required = ("cvttsd2si", "movq\t%rax, 0x348(%rdx)", "movb\t$0x1, 0x350(%rdx)")
    ink_required = ("cvttsd2si", "movq\t%rax, 0x2d0(%rdx)", "movb\t$0x1, 0x2d8(%rdx)")
    missing = {
        "quality_setter": [item for item in quality_required if item not in quality],
        "quality_selector": [item for item in selector_required if item not in selector],
        "media_setter": [item for item in media_required if item not in media],
        "ink_setter": [item for item in ink_required if item not in ink],
    }
    missing = {name: items for name, items in missing.items() if items}
    if missing:
        raise ValueError(f"incomplete NativeEngine bridge evidence: {missing!r}")
    return {
        "media": {"app_value_converted_to_pic_data": True},
        "ink": {"app_value_converted_to_pic_data": True},
        "quality": {
            "resolved_through_current_printer_range": True,
            "selected_value_passed_to_pic_data": True,
        },
    }


def media_query_evidence(disassembly: str) -> dict[str, object]:
    """Verify the separate NativeEngine media-query handler is file-only."""
    query = function_body(disassembly, MEDIA_QUERY)
    required = (
        'literal pool for: "JKEY_PRINTER_PIC_FOLDER"',
        'literal pool for: "JKEY_PRINTER_QUEUE_NAME"',
        'literal pool for: "JKEY_PRINTER_MEDIA_ID"',
        "__ZN15ParameterSetter17SetMediaParameter",
        'literal pool for: "JKEY_PRINTER_JSON_PATH"',
        "__ZN13JsonParameter11WriteToFile",
    )
    missing = [item for item in required if item not in query]
    if missing:
        raise ValueError(f"incomplete NativeEngine media query evidence: {missing!r}")
    if "PrintPage" in query:
        raise ValueError("media query unexpectedly references PrintPage")
    return {
        "requires_pic_folder_queue_and_media": True,
        "writes_media_parameters_to_caller_json_path": True,
        "print_page_reference_absent": True,
    }


def grayscale_query_evidence(disassembly: str) -> dict[str, object]:
    """Verify the pure RGB-list grayscale query does not take an image path."""
    query = function_body(disassembly, GRAYSCALE_QUERY)
    required = (
        'literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"',
        'literal pool for: "JKEY_CONVERT_SRC_COLOR"',
        'literal pool for: "JKEY_CONVERT_DST_COLOR_INFO"',
        "__ZN13JsonParameter12GetJSONArray",
        "__ZN13JsonParameter13SetJSONObject",
    )
    missing = [item for item in required if item not in query]
    if missing:
        raise ValueError(f"incomplete NativeEngine grayscale query evidence: {missing!r}")
    forbidden = ("PrintPage", "WriteDstRawImageToFile", "JKEY_ORIGINAL_IMAGE_PATH")
    present = [item for item in forbidden if item in query]
    if present:
        raise ValueError(f"grayscale query unexpectedly references: {present!r}")
    return {
        "accepts_packed_rgb_list": True,
        "returns_packed_rgb_map": True,
        "image_and_print_references_absent": True,
    }


def vibrant_query_evidence(disassembly: str) -> dict[str, object]:
    """Verify the pure color-list Vibrant query avoids image/page handling."""
    query = function_body(disassembly, VIBRANT_QUERY)
    required = (
        'literal pool for: "JKEY_SRGB_MATCHING"',
        'literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"',
        'literal pool for: "JKEY_CONVERT_DST_COLOR_INFO"',
        "__ZN17ColorMatchManager23CreateColorMatchedImage",
        "__ZN13JsonParameter13SetJSONObject",
    )
    missing = [item for item in required if item not in query]
    if missing:
        raise ValueError(f"incomplete NativeEngine vibrant query evidence: {missing!r}")
    forbidden = ("PrintPage", "WriteDstRawImageToFile", "JKEY_ORIGINAL_IMAGE_PATH")
    present = [item for item in forbidden if item in query]
    if present:
        raise ValueError(f"vibrant query unexpectedly references: {present!r}")
    return {
        "accepts_packed_rgb_list": True,
        "uses_app_color_match_manager": True,
        "image_and_print_references_absent": True,
    }


def matching_query_evidence(disassembly: str) -> dict[str, object]:
    """Verify the ICC-backed packed-color matching query avoids page I/O."""
    query = function_body(disassembly, MATCHING_QUERY)
    required = (
        'literal pool for: "JKEY_CM_OUT_PROFILE_PATH"',
        'literal pool for: "JKEY_CM_RENDERING_INTENT"',
        'literal pool for: "JKEY_DIRECT_INTENT"',
        'literal pool for: "JKEY_SRGB_MATCHING"',
        'literal pool for: "JKEY_CM_BLACKPOINTREVISION"',
        'literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"',
        'literal pool for: "JKEY_CONVERT_DST_COLOR_INFO"',
        "__ZN17ColorMatchManager23CreateColorMatchedImage",
    )
    missing = [item for item in required if item not in query]
    if missing:
        raise ValueError(f"incomplete NativeEngine matching query evidence: {missing!r}")
    forbidden = ("PrintPage", "WriteDstRawImageToFile", "JKEY_ORIGINAL_IMAGE_PATH")
    present = [item for item in forbidden if item in query]
    if present:
        raise ValueError(f"matching query unexpectedly references: {present!r}")
    return {
        "accepts_explicit_icc_and_intents": True,
        "accepts_packed_rgb_list": True,
        "image_and_print_references_absent": True,
    }


def abwp_query_evidence(disassembly: str) -> dict[str, object]:
    """Recover the live Advanced B&W JSON schema, not a protocol mapping."""
    query = function_body(disassembly, ABWP_QUERY)
    info = function_body(disassembly, ABWP_INFO)
    required_query = ('literal pool for: "JKEY_CONVERT_SRC_COLOR_LIST"', 'literal pool for: "JKEY_CONVERT_SRC_COLOR"', "__ZN11ColorChange23GetAppliedABWPColorImpl")
    keys = ("JKEY_ABWP_VALUE", "JKEY_ABWP_CIRCLE_X", "JKEY_ABWP_CIRCLE_Y", "JKEY_ABWP_GAMMA", "JKEY_ABWP_BRIGHTNESS", "JKEY_ABWP_CONTRAST", "JKEY_ABWP_SHADOW", "JKEY_ABWP_HIGHLIGHT", "JKEY_ABWP_MAX_OD", "JKEY_ABWP_HIGHLIGHT_POINT")
    missing = {"query": [item for item in required_query if item not in query], "info": [f'literal pool for: "{key}"' for key in keys if f'literal pool for: "{key}"' not in info]}
    missing = {name: values for name, values in missing.items() if values}
    if missing:
        raise ValueError(f"incomplete NativeEngine ABW query evidence: {missing!r}")
    return {"accepts_packed_rgb_list": True, "accepts_named_abwp_value_object": True}


def vibrant_image_evidence(disassembly: str) -> dict[str, object]:
    """Recover the APF image route shared by Film and Vibrant modes.

    This establishes the native handler's inputs and local operation ordering.
    It deliberately does not infer the proprietary APF cache-file schema or
    claim that the cache is portable.
    """
    update = function_body(disassembly, VIBRANT_IMAGE_UPDATE)
    required = (
        'literal pool for: "JKEY_RAW_IMAGE_WIDTH"',
        'literal pool for: "JKEY_RAW_IMAGE_HEIGHT"',
        'literal pool for: "JKEY_PAGE_COLOR_TYPE"',
        'literal pool for: "JKEY_SRGB_MATCHING"',
        'literal pool for: "JKEY_ORIGINAL_IMAGE_PATH"',
        'literal pool for: "JKEY_PRINTER_QUEUE_NAME"',
        'literal pool for: "JKEY_EXIF_JSON_PATH"',
        "__ZN11ColorChange17CreateSrcImageRep",
        "__ZN11ColorChange24GetEmbededICCProfilePath",
        "__ZN17ColorMatchManager36DetemineCMMSettingsWithApfForPreview",
        "__ZN17ColorMatchManager19CheckEnableProfiles",
        "__ZN12CacheUtility19GetApfCacheFilePath",
        "__ZN17ColorMatchManager14CreateAPFImage",
        "__ZN11ColorChange22WriteDstRawImageToFile",
    )
    missing = [item for item in required if item not in update]
    if missing:
        raise ValueError(f"incomplete NativeEngine Film/Vibrant image evidence: {missing!r}")
    return {
        "shared_film_vibrant_image_handler": True,
        "requires_original_queue_and_exif_context": True,
        "derives_apf_cache_path": True,
        "uses_embedded_profile_and_apf_color_management": True,
        "writes_local_destination_raw_image": True,
    }


def disassemble_x86_64(engine: Path, objdump: str) -> str:
    if not engine.is_file():
        raise ValueError(f"Epson Print Layout NativeEngine is unavailable: {engine}")
    if not Path(objdump).is_file() and shutil.which(objdump) is None:
        raise ValueError("llvm-objdump is unavailable; pass --llvm-objdump PATH")
    architecture = subprocess.run(["file", "-b", str(engine)], check=True, text=True, stdout=subprocess.PIPE).stdout
    if "x86_64" not in architecture:
        raise ValueError(f"expected an x86_64 NativeEngine, found: {architecture.strip()}")
    return subprocess.run(
        [objdump, "--macho", "--arch=x86_64", "--disassemble", str(engine)],
        check=True,
        text=True,
        stdout=subprocess.PIPE,
    ).stdout


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--native-engine", type=Path, default=DEFAULT_ENGINE)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    try:
        disassembly = disassemble_x86_64(args.native_engine, args.llvm_objdump)
        fields = bridge_evidence(disassembly)
        media_query = media_query_evidence(disassembly)
        grayscale_query = grayscale_query_evidence(disassembly)
        vibrant_query = vibrant_query_evidence(disassembly)
        matching_query = matching_query_evidence(disassembly)
        abwp_query = abwp_query_evidence(disassembly)
        vibrant_image = vibrant_image_evidence(disassembly)
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({
        "native_engine": str(args.native_engine),
        "architecture": "x86_64",
        "bridge": fields,
        "media_query": media_query,
        "grayscale_query": grayscale_query,
        "vibrant_query": vibrant_query,
        "matching_query": matching_query,
        "abwp_query": abwp_query,
        "vibrant_image": vibrant_image,
        "evidence_level": "static Epson Print Layout NativeEngine analysis",
        "limitation": "PIC data fields are not ESC/P-R records; numeric value mapping still requires a trace or capture.",
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
