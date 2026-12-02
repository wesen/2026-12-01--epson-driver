#!/usr/bin/env python3
"""Verify the installed Epson PIC bridge stops at macOS print-session data.

PIC is Epson's app/driver integration layer.  This read-only verifier checks
the installed arm64 PICCommon dispatcher and PIC3 implementation of
``PIC_SetToDriver``.  It establishes the handoff to macOS print-session data;
it does not open a print dialog, mutate print settings, run a filter, or
contact a printer.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path


PIC_ROOT = Path("/Library/Printers/EPSON/EPSON PIC Folder")
DEFAULT_COMMON = PIC_ROOT / "PICCommon.framework/Versions/A/PICCommon"
DEFAULT_PIC3 = PIC_ROOT / "Modules/PIC3.framework/Versions/A/PIC3"
COMMON_API = "_PIC_SetToDriver"
COMMON_IMPL = "__ZN10CPicCommon15PIC_SetToDriverEv"
PIC3_API = "_PIC_SetToDriver"
PIC3_IMPL = "__ZN4CPic15PIC_SetToDriverEv"
PIC_SETTING_SYNC = "__ZN11CPICSetting31SyncPICDataWithPrintSessionDataEv"
CACAO_SETTING_SYNC = "__ZN16CCacaoPICSetting31SyncPICDataWithPrintSessionDataEv"
CACAO_PRINT_SETTING_SYNC = "__ZN18CCacaoPrintSetting21SetToPrintSessionDataER12CPICDataInfoP20OpaquePMPrintSessionP18OpaquePMPageFormatP21OpaquePMPrintSettings"
PIC3_PRINTER_SPECIFIES = "__ZN4CPic20PIC_PrinterSpecifiesER15PIC_PRINTERTYPERA512_Kh"
PIC3_SETUP_PRINTER = "__ZN11CPICSetting12SetupPrinterEPKhi"
PIC3_SETUP_PRINTER_PLUGIN = "__ZN11CPICSetting18SetupPrinterPluginEPK10__CFStringS2_PiP12CPrinterList"
PIC3_GET_PLUGIN_NAME = "__Z13GetPluginNamePK10__CFStringS1_PS1_P12CPrinterList"
PIC3_COMMON_BUILD_DATABASE = "__ZN28CCommonPrinterPluginAccessor13BuildDatabaseEv"


def function_body(disassembly: str, symbol: str) -> str:
    match = re.search(
        rf"^{re.escape(symbol)}:\n(.*?)(?=^[A-Za-z_][A-Za-z0-9_]*:\n|\\Z)",
        disassembly,
        re.MULTILINE | re.DOTALL,
    )
    if match is None:
        raise ValueError(f"symbol not found in PIC disassembly: {symbol}")
    return match.group(0)


def common_evidence(disassembly: str) -> dict[str, bool]:
    """Verify PICCommon dispatches SetToDriver to its selected PIC module."""
    facade = function_body(disassembly, COMMON_API)
    implementation = function_body(disassembly, COMMON_IMPL)
    # The C API calls PICCommon's local dispatcher directly. That dispatcher,
    # rather than the facade itself, selects and invokes the loaded module.
    required_facade = (COMMON_IMPL,)
    required_implementation = ("FetchItemPtr", "blr\tx8")
    missing = {
        "facade": [item for item in required_facade if item not in facade],
        "implementation": [item for item in required_implementation if item not in implementation],
    }
    missing = {name: values for name, values in missing.items() if values}
    if missing:
        raise ValueError(f"incomplete PICCommon dispatcher evidence: {missing!r}")
    return {
        "public_api_dispatches_to_selected_pic_module": True,
        "module_call_is_indirect_through_framework_table": True,
    }


def pic3_evidence(disassembly: str) -> dict[str, bool]:
    """Verify PIC3 syncs resolved PIC data into a macOS print session."""
    facade = function_body(disassembly, PIC3_API)
    implementation = function_body(disassembly, PIC3_IMPL)
    required_facade = (PIC3_IMPL,)
    required_implementation = (
        "__ZN11CPICSetting31SyncPICDataWithPrintSessionDataEv",
        "__ZN11CPICSetting18ResetPICDataResultEv",
    )
    missing = {
        "facade": [item for item in required_facade if item not in facade],
        "implementation": [item for item in required_implementation if item not in implementation],
    }
    missing = {name: values for name, values in missing.items() if values}
    if missing:
        raise ValueError(f"incomplete PIC3 print-session evidence: {missing!r}")
    return {
        "pic_data_synced_to_macos_print_session": True,
        "pic_result_reset_after_sync": True,
    }


def ticket_sync_evidence(disassembly: str) -> dict[str, bool]:
    """Verify PIC3's per-setting ticket conversion contract structurally."""
    base_sync = function_body(disassembly, PIC_SETTING_SYNC)
    cacao_sync = function_body(disassembly, CACAO_SETTING_SYNC)
    required_base = ("ldr\tx8, [x8, #0x98]", "blr\tx8")
    required_cacao = (
        "__ZN16CCacaoPICSetting27FindPrintSettingByKeyStringEPK10__CFString",
        "__ZN12CPICDataInfo11GetDataInfoER11PIC_DATAINFh",
        "blr\tx8",
    )
    missing = {
        "base_sync": [item for item in required_base if item not in base_sync],
        "cacao_sync": [item for item in required_cacao if item not in cacao_sync],
        "per_setting_signature": [] if CACAO_PRINT_SETTING_SYNC in disassembly else [CACAO_PRINT_SETTING_SYNC],
    }
    missing = {name: values for name, values in missing.items() if values}
    if missing:
        raise ValueError(f"incomplete PIC3 per-setting ticket evidence: {missing!r}")
    return {
        "base_pic_setting_uses_virtual_ticket_sync": True,
        "cacao_sync_resolves_print_setting_by_key": True,
        "cacao_sync_delegates_per_setting_conversion": True,
        "per_setting_converter_accepts_macos_session_page_and_settings": True,
    }


def printer_setup_evidence(disassembly: str) -> dict[str, bool]:
    """Verify the PIC3 resolution path enters local PrintCore/plugin setup.

    This proves the required setup boundary structurally. It neither claims
    that the standalone process has supplied all database inputs nor attempts
    any driver synchronization or print output.
    """
    resolve = function_body(disassembly, PIC3_PRINTER_SPECIFIES)
    setup = function_body(disassembly, PIC3_SETUP_PRINTER)
    plugin = function_body(disassembly, PIC3_SETUP_PRINTER_PLUGIN)
    required = {
        "resolution": (PIC3_SETUP_PRINTER,),
        "setup": (
            "_PMCreateSession",
            "_PMPrinterCreateFromPrinterID",
            "__ZN12CPrinterList17GetCurrentPrinter",
            PIC3_SETUP_PRINTER_PLUGIN,
        ),
        "plugin": (
            "__Z13GetPluginNamePK10__CFStringS1_PS1_P12CPrinterList",
            "__ZN22CPrinterPluginAccessorC1EPK10__CFStringS2_",
            "__ZN28CCommonPrinterPluginAccessorC1EPK10__CFString",
            "blr\tx8",
        ),
    }
    bodies = {"resolution": resolve, "setup": setup, "plugin": plugin}
    missing = {
        name: [item for item in items if item not in bodies[name]]
        for name, items in required.items()
    }
    missing = {name: values for name, values in missing.items() if values}
    if missing:
        raise ValueError(f"incomplete PIC3 printer-setup evidence: {missing!r}")
    return {
        "pic3_resolution_enters_printer_setup": True,
        "printer_setup_creates_local_printcore_context": True,
        "printer_setup_uses_printer_identifier_and_metadata": True,
        "printer_setup_resolves_and_initializes_plugin_accessor": True,
    }


def plugin_database_evidence(disassembly: str) -> dict[str, bool]:
    """Verify PIC3's plugin lookup and common-accessor database boundary."""
    lookup = function_body(disassembly, PIC3_GET_PLUGIN_NAME)
    database = function_body(disassembly, PIC3_COMMON_BUILD_DATABASE)
    required = {
        "lookup": (
            "__ZL24CreatePICPluginModelNamePK10__CFStringS1_PS1_S2_P12CPrinterList",
            "__ZL22CreateMachinePluginURLPK10__CFString",
            "__ZN12UFileManager7IsExistEPK7__CFURL",
        ),
        "database": (
            "_CFBundleGetBundleWithIdentifier",
            "__ZN28CCommonPrinterPluginAccessor16SetupCacaoOpenerEP20OpaquePMPrintSession",
            "__ZN28CCommonPrinterPluginAccessor16BuildPrinterInfoEP20OpaquePMPrintSession",
            "__ZN28CCommonPrinterPluginAccessor16BuildCommandListEP20OpaquePMPrintSession",
            "__ZN28CCommonPrinterPluginAccessor22BuildPluginSettingListEP20OpaquePMPrintSession",
        ),
    }
    bodies = {"lookup": lookup, "database": database}
    missing = {
        name: [item for item in items if item not in bodies[name]]
        for name, items in required.items()
    }
    missing = {name: values for name, values in missing.items() if values}
    if missing:
        raise ValueError(f"incomplete PIC3 plugin/database evidence: {missing!r}")
    return {
        "plugin_name_is_derived_and_checked_as_a_local_bundle": True,
        "common_accessor_builds_cacao_database_context": True,
        "common_accessor_builds_printer_commands_and_settings": True,
    }


def disassemble_arm64(binary: Path, otool: str) -> str:
    if not binary.is_file():
        raise ValueError(f"installed PIC binary is unavailable: {binary}")
    if not Path(otool).is_file() and shutil.which(otool) is None:
        raise ValueError("otool is unavailable; pass --otool PATH")
    architecture = subprocess.run(
        ["file", "-b", str(binary)], check=True, text=True, stdout=subprocess.PIPE
    ).stdout
    if "arm64" not in architecture:
        raise ValueError(f"expected an arm64 PIC binary, found: {architecture.strip()}")
    return subprocess.run(
        [otool, "-tvV", "-arch", "arm64", str(binary)],
        check=True,
        text=True,
        stdout=subprocess.PIPE,
    ).stdout


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pic-common", type=Path, default=DEFAULT_COMMON)
    parser.add_argument("--pic3", type=Path, default=DEFAULT_PIC3)
    parser.add_argument("--otool", default="otool")
    args = parser.parse_args()
    try:
        common = common_evidence(disassemble_arm64(args.pic_common, args.otool))
        pic3_disassembly = disassemble_arm64(args.pic3, args.otool)
        pic3 = pic3_evidence(pic3_disassembly)
        ticket_sync = ticket_sync_evidence(pic3_disassembly)
        printer_setup = printer_setup_evidence(pic3_disassembly)
        plugin_database = plugin_database_evidence(pic3_disassembly)
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps({
        "architecture": "arm64",
        "pic_common": str(args.pic_common),
        "pic3": str(args.pic3),
        "pic_common_dispatcher": common,
        "pic3_driver_bridge": pic3,
        "pic3_per_setting_ticket_contract": ticket_sync,
        "pic3_printer_setup_contract": printer_setup,
        "pic3_plugin_database_contract": plugin_database,
        "evidence_level": "static installed Epson PIC framework analysis",
        "limitation": (
            "This establishes PIC-to-macOS print-session synchronization, not a "
            "complete CUPS ticket or an ESC/P-R byte mapping."
        ),
    }, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
