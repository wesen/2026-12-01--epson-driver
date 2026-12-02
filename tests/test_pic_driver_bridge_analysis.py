"""Tests for the pure PIC SetToDriver signature checks."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/32-analyze-pic-driver-bridge.py"
SPEC = importlib.util.spec_from_file_location("pic_driver_bridge", SCRIPT)
assert SPEC and SPEC.loader
analysis = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(analysis)


def test_common_evidence_identifies_dispatcher_boundary():
    disassembly = f"""{analysis.COMMON_API}:
 bl\t{analysis.COMMON_IMPL}
next:
{analysis.COMMON_IMPL}:
 bl\t__ZN10TDataArrayI13PIC_FRAMEWORKE12FetchItemPtrEi
 blr\tx8
next:
"""
    assert analysis.common_evidence(disassembly) == {
        "public_api_dispatches_to_selected_pic_module": True,
        "module_call_is_indirect_through_framework_table": True,
    }


def test_common_evidence_rejects_missing_internal_module_dispatch():
    disassembly = f"""{analysis.COMMON_API}:
 bl\t{analysis.COMMON_IMPL}
next:
{analysis.COMMON_IMPL}:
 bl\t__ZN10TDataArrayI13PIC_FRAMEWORKE12FetchItemPtrEi
next:
"""
    with pytest.raises(ValueError, match="implementation"):
        analysis.common_evidence(disassembly)


def test_pic3_evidence_identifies_print_session_sync():
    disassembly = f"""{analysis.PIC3_API}:
 bl\t{analysis.PIC3_IMPL}
next:
{analysis.PIC3_IMPL}:
 bl\t__ZN11CPICSetting31SyncPICDataWithPrintSessionDataEv
 bl\t__ZN11CPICSetting18ResetPICDataResultEv
next:
"""
    assert analysis.pic3_evidence(disassembly) == {
        "pic_data_synced_to_macos_print_session": True,
        "pic_result_reset_after_sync": True,
    }


def test_pic3_evidence_rejects_missing_reset():
    disassembly = f"""{analysis.PIC3_API}:
 bl\t{analysis.PIC3_IMPL}
next:
{analysis.PIC3_IMPL}:
 bl\t__ZN11CPICSetting31SyncPICDataWithPrintSessionDataEv
next:
"""
    with pytest.raises(ValueError, match="implementation"):
        analysis.pic3_evidence(disassembly)


def test_ticket_sync_evidence_recovers_per_setting_contract():
    disassembly = f"""{analysis.PIC_SETTING_SYNC}:
 ldr\tx8, [x8, #0x98]
 blr\tx8
next:
{analysis.CACAO_SETTING_SYNC}:
 bl\t__ZN16CCacaoPICSetting27FindPrintSettingByKeyStringEPK10__CFString
 bl\t__ZN12CPICDataInfo11GetDataInfoER11PIC_DATAINFh
 blr\tx8
next:
{analysis.CACAO_PRINT_SETTING_SYNC}:
 ret
next:
"""
    assert analysis.ticket_sync_evidence(disassembly) == {
        "base_pic_setting_uses_virtual_ticket_sync": True,
        "cacao_sync_resolves_print_setting_by_key": True,
        "cacao_sync_delegates_per_setting_conversion": True,
        "per_setting_converter_accepts_macos_session_page_and_settings": True,
    }


def test_ticket_sync_evidence_rejects_missing_key_lookup():
    disassembly = f"""{analysis.PIC_SETTING_SYNC}:
 ldr\tx8, [x8, #0x98]
 blr\tx8
next:
{analysis.CACAO_SETTING_SYNC}:
 bl\t__ZN12CPICDataInfo11GetDataInfoER11PIC_DATAINFh
 blr\tx8
next:
{analysis.CACAO_PRINT_SETTING_SYNC}:
 ret
next:
"""
    with pytest.raises(ValueError, match="cacao_sync"):
        analysis.ticket_sync_evidence(disassembly)


def test_printer_setup_evidence_identifies_printcore_and_plugin_boundary():
    disassembly = f"""{analysis.PIC3_PRINTER_SPECIFIES}:
 bl\t{analysis.PIC3_SETUP_PRINTER}
next:
{analysis.PIC3_SETUP_PRINTER}:
 bl\t_PMCreateSession
 bl\t_PMPrinterCreateFromPrinterID
 bl\t__ZN12CPrinterList17GetCurrentPrinterEP20OpaquePMPrintSessionP18OpaquePMPageFormatP21OpaquePMPrintSettingsRlS6_
 bl\t{analysis.PIC3_SETUP_PRINTER_PLUGIN}
next:
{analysis.PIC3_SETUP_PRINTER_PLUGIN}:
 bl\t__Z13GetPluginNamePK10__CFStringS1_PS1_P12CPrinterList
 bl\t__ZN22CPrinterPluginAccessorC1EPK10__CFStringS2_
 bl\t__ZN28CCommonPrinterPluginAccessorC1EPK10__CFString
 blr\tx8
next:
"""
    assert analysis.printer_setup_evidence(disassembly) == {
        "pic3_resolution_enters_printer_setup": True,
        "printer_setup_creates_local_printcore_context": True,
        "printer_setup_uses_printer_identifier_and_metadata": True,
        "printer_setup_resolves_and_initializes_plugin_accessor": True,
    }


def test_printer_setup_evidence_rejects_missing_plugin_resolution():
    disassembly = f"""{analysis.PIC3_PRINTER_SPECIFIES}:
 bl\t{analysis.PIC3_SETUP_PRINTER}
next:
{analysis.PIC3_SETUP_PRINTER}:
 bl\t_PMCreateSession
 bl\t_PMPrinterCreateFromPrinterID
 bl\t__ZN12CPrinterList17GetCurrentPrinterEP20OpaquePMPrintSessionP18OpaquePMPageFormatP21OpaquePMPrintSettingsRlS6_
 bl\t{analysis.PIC3_SETUP_PRINTER_PLUGIN}
next:
{analysis.PIC3_SETUP_PRINTER_PLUGIN}:
 bl\t__Z13GetPluginNamePK10__CFStringS1_PS1_P12CPrinterList
 bl\t__ZN22CPrinterPluginAccessorC1EPK10__CFStringS2_
 blr\tx8
next:
"""
    with pytest.raises(ValueError, match="plugin"):
        analysis.printer_setup_evidence(disassembly)


def test_plugin_database_evidence_identifies_lookup_and_common_fallback_setup():
    disassembly = f"""{analysis.PIC3_GET_PLUGIN_NAME}:
 bl\t__ZL24CreatePICPluginModelNamePK10__CFStringS1_PS1_S2_P12CPrinterList
 bl\t__ZL22CreateMachinePluginURLPK10__CFString
 bl\t__ZN12UFileManager7IsExistEPK7__CFURL
next:
{analysis.PIC3_COMMON_BUILD_DATABASE}:
 bl\t_CFBundleGetBundleWithIdentifier
 bl\t__ZN28CCommonPrinterPluginAccessor16SetupCacaoOpenerEP20OpaquePMPrintSession
 bl\t__ZN28CCommonPrinterPluginAccessor16BuildPrinterInfoEP20OpaquePMPrintSession
 bl\t__ZN28CCommonPrinterPluginAccessor16BuildCommandListEP20OpaquePMPrintSession
 bl\t__ZN28CCommonPrinterPluginAccessor22BuildPluginSettingListEP20OpaquePMPrintSession
next:
"""
    assert analysis.plugin_database_evidence(disassembly) == {
        "plugin_name_is_derived_and_checked_as_a_local_bundle": True,
        "common_accessor_builds_cacao_database_context": True,
        "common_accessor_builds_printer_commands_and_settings": True,
    }


def test_plugin_database_evidence_rejects_missing_common_database_build_step():
    disassembly = f"""{analysis.PIC3_GET_PLUGIN_NAME}:
 bl\t__ZL24CreatePICPluginModelNamePK10__CFStringS1_PS1_S2_P12CPrinterList
 bl\t__ZL22CreateMachinePluginURLPK10__CFString
 bl\t__ZN12UFileManager7IsExistEPK7__CFURL
next:
{analysis.PIC3_COMMON_BUILD_DATABASE}:
 bl\t_CFBundleGetBundleWithIdentifier
 bl\t__ZN28CCommonPrinterPluginAccessor16SetupCacaoOpenerEP20OpaquePMPrintSession
 bl\t__ZN28CCommonPrinterPluginAccessor16BuildPrinterInfoEP20OpaquePMPrintSession
 bl\t__ZN28CCommonPrinterPluginAccessor16BuildCommandListEP20OpaquePMPrintSession
next:
"""
    with pytest.raises(ValueError, match="database"):
        analysis.plugin_database_evidence(disassembly)
