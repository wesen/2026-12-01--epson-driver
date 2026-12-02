#!/usr/bin/env python3
"""Check how the installed x86_64 Epson opener converts numeric setting IDs."""
import argparse
import importlib.util
import json
import re
from pathlib import Path

HELPER = Path(__file__).with_name("30-analyze-epl-native-bridge.py")
spec = importlib.util.spec_from_file_location("native_bridge", HELPER)
assert spec and spec.loader
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

DEFAULT_OPENER = Path("/Library/Printers/EPSON/InkjetPrinter2/Libraries/EPIJOpener.framework/Versions/A/EPIJOpener")
SET_DATA = "__ZN12CDataManager7SetDataEyx"
KEY_CONVERTER = "__ZN12CDataManager29DataIDToVendorCupsKeyCFStringEyP9CCFString"
CHAR_CONVERTER = "__ZN7UString16CharCodeToStringEyPc"
VALUE_CONVERTER = "__ZN9CCFString6CreateEx"


def analyze(disassembly: str) -> dict:
    setter = bridge.function_body(disassembly, SET_DATA)
    key = bridge.function_body(disassembly, KEY_CONVERTER)
    char = bridge.function_body(disassembly, CHAR_CONVERTER)
    value = bridge.function_body(disassembly, VALUE_CONVERTER)
    checks = {
        "numeric SetData conversion": (setter, [r"movq\s+%rdx, %r15", r"movq\s+%rsi, %rbx",
            r"movq\s+%rbx, %rdi", re.escape(KEY_CONVERTER), r"movq\s+%r15, %rsi",
            re.escape(VALUE_CONVERTER), "SendMessageToEPIJDataManager"]),
        "vendor-key construction": (key, [re.escape(CHAR_CONVERTER), r'Objc cfstring ref: @"EPIJ_"',
            r"CCFMutableString6Create", r"CCFMutableString6AppendEPKc"]),
        "big-endian character extraction": (char, [r"movabsq\s+\$-0x100000000000000, %r8",
            r"movl\s+\$0x38, %ecx", r"andq\s+%rdi, %rax", r"shrq\s+%cl, %rax",
            r"movb\s+%al, \(%rsi\)", r"shrq\s+\$0x8, %r8"]),
        "decimal value formatting": (value, [r'Objc cfstring ref: @"%qi"'])
    }
    for label, (body, patterns) in checks.items():
        if any(not re.search(pattern, body) for pattern in patterns):
            raise ValueError(f"missing expected {label} evidence")
    identifier = 0x496E6B5F
    suffix = identifier.to_bytes(8, "big").lstrip(b"\0").decode("ascii")
    return {"architecture": "x86_64", "setting_id": hex(identifier), "setting_id_text": suffix,
            "vendor_key": "EPIJ_" + suffix, "setting_value": 3, "formatted_value": "3",
            "limitation": "static generic CDataManager::SetData behavior; active ET-8550 runtime handoff, PM ticket, driver ColorID and emitted command are not verified"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--opener", type=Path, default=DEFAULT_OPENER)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    print(json.dumps(analyze(bridge.disassemble_x86_64(args.opener, args.llvm_objdump)), indent=2))


if __name__ == "__main__":
    main()
