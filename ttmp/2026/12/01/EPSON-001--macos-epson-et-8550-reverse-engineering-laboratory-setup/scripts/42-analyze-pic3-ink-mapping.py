#!/usr/bin/env python3
"""Verify the installed x86_64 PIC3 Ink item and Cacao conversion statically."""
import argparse
import importlib.util
import json
import re
from pathlib import Path

HELPER = Path(__file__).with_name("30-analyze-epl-native-bridge.py")
spec = importlib.util.spec_from_file_location("epl_native_bridge", HELPER)
assert spec and spec.loader
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

DEFAULT_PIC3 = Path("/Library/Printers/EPSON/EPSON PIC Folder/Modules/PIC3.framework/Versions/A/PIC3")
DATA_READER = "__ZN12CPICDataInfo11SetDataInfoERK11PIC_DATAINF"
CONVERTER = "__ZN16CCacaoInkSetting17CreateSettingDataEiRjRPyRPxR10TDataArrayIP18CCacaoPrintSettingE"


def analyze(disassembly: str) -> dict:
    reader = bridge.function_body(disassembly, DATA_READER)
    if not re.search(r"movq\s+%rsi, %rbx", reader):
        raise ValueError("missing PIC_DATAINF input register handoff")
    ink = reader.partition('Objc cfstring ref: @"Ink"')[2]
    if not ink:
        raise ValueError("missing PIC Ink key")
    ink, separator, _ = ink.partition("__ZN10TDataArrayI7PICDataE7AddItemERKS0_")
    if not separator:
        raise ValueError("missing PIC Ink item insertion")
    if not re.search(r"leaq\s+0x2d0\(%rbx\), %rsi", ink) or not re.search(r"movl\s+0x2d0\(%rbx\), %eax", ink):
        raise ValueError("missing PIC Ink data at offset 0x2d0")
    body = bridge.function_body(disassembly, CONVERTER)
    required = (r"movq\s+%r8, %r14", r"movq\s+%rcx, %r13", r"movq\s+%rdx, %r15",
                r"movl\s+%esi, %ebx", r"cmpl\s+\$0x3, %ebx", r"movl\s+\$0x1, \(%r15\)",
                r"movq\s+\$0x496e6b5f, \(%rax\)", r"decl\s+%ebx",
                r"cmpl\s+\$0x4, %ebx", r"movslq\s+\(%rax,%rbx,4\), %rcx",
                r"addq\s+%rax, %rcx", r"jmpq\s+\*%rcx")
    if any(not re.search(pattern, body) for pattern in required):
        raise ValueError("missing expected Cacao Ink conversion instructions")
    lea = re.search(r"^\s*([0-9a-f]+):\s*((?:[0-9a-f]{2}\s+)+)\s*leaq\s+0x([0-9a-f]+)\(%rip\), %rax", body, re.M)
    if not lea:
        raise ValueError("missing Cacao Ink jump table base")
    base = int(lea.group(1), 16) + len(lea.group(2).split()) + int(lea.group(3), 16)
    entries = {int(address, 16): int(value) for address, value in re.findall(
        r"^\s*([0-9a-f]+):\s*(?:[0-9a-f]{2}\s+)+\s*\.long\s+(\d+)", body, re.M)}
    try:
        raw = entries[base + 3 * 4]  # Ink=4, indexed by value minus one.
    except KeyError as exc:
        raise ValueError("missing Ink=4 jump table entry") from exc
    target = base + (raw if raw < 2**31 else raw - 2**32)
    target_match = re.search(r"^\s*" + format(target, "x") + r":.*?movq\s+\(%r14\), %rax\s*\n[^\n]*movq\s+\$0x([0-9a-f]+), \(%rax\)", body, re.M)
    if not target_match:
        raise ValueError("jump target does not write an option value")
    value = int(target_match.group(1), 16)
    if value != 3:
        raise ValueError(f"unexpected Ink_ value {value}")
    return {"architecture": "x86_64", "pic_item": "Ink", "pic_datainf_value_offset": "0x2d0",
            "pic_ink_value": 4, "setting_identifier": "Ink_", "setting_id": "0x496e6b5f",
            "setting_value": value, "jump_table_base": hex(base), "jump_target": hex(target),
            "limitation": "static PIC3 conversion only; ET-8550 plugin selection, live ticket, driver ColorID and printer command remain unverified"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pic3", type=Path, default=DEFAULT_PIC3)
    parser.add_argument("--llvm-objdump", default="/opt/homebrew/opt/llvm/bin/llvm-objdump")
    args = parser.parse_args()
    print(json.dumps(analyze(bridge.disassemble_x86_64(args.pic3, args.llvm_objdump)), indent=2))


if __name__ == "__main__":
    main()
