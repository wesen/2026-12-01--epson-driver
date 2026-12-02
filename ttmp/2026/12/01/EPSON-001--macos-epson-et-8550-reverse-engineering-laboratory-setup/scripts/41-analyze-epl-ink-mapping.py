#!/usr/bin/env python3
"""Statically verify the app color-type to PIC ink-setting conversion."""
import argparse
import importlib.util
import json
import re
from pathlib import Path

HELPER = Path(__file__).with_name('30-analyze-epl-native-bridge.py')
spec = importlib.util.spec_from_file_location('epl_native_bridge', HELPER)
assert spec and spec.loader
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

SYMBOL = '__ZN20ParameterConditioner15ParseInkSettingER13JsonParameterRdRi'
PARSER = '__ZN20ParameterConditioner17ParsePrintSettingER13JsonParameterRN4EPPI25CurrentPrinterSettingInfoE'
PIC_SETTER = '__ZN25CPICPrinterSettingWrapper23SetInkParamToPICDataInfERKN4EPPI25CurrentPrinterSettingInfoEP11PIC_DATAINF'


def analyze(disassembly: str) -> dict[str, object]:
    body = bridge.function_body(disassembly, SYMBOL)
    if 'literal pool for: "JKEY_PAGE_COLOR_TYPE"' not in body:
        raise ValueError('missing page color type key')
    if not re.search(r'decl\s+%eax', body) or not re.search(r'cmpl\s+\$0x4, %eax', body):
        raise ValueError('unexpected jump table bounds')
    lea = re.search(r'^\s*([0-9a-f]+):\s*((?:[0-9a-f]{2}\s+)+)\s*leaq\s+0x([0-9a-f]+)\(%rip\), %rdx', body, re.M)
    if not lea:
        raise ValueError('missing RIP-relative jump table base')
    base = int(lea.group(1), 16) + len(lea.group(2).split()) + int(lea.group(3), 16)
    entries = {}
    for addr, value in re.findall(r'^\s*([0-9a-f]+):\s*(?:[0-9a-f]{2}\s+)+\s*\.long\s+(\d+)', body, re.M):
        entries[int(addr, 16)] = int(value)
    try:
        raw = entries[base + 4]  # color type 2; table index is color type minus 1
    except KeyError as exc:
        raise ValueError('missing jump table entry for color type 2') from exc
    displacement = raw if raw < 2**31 else raw - 2**32
    target = base + displacement
    target_line = re.search(r'^\s*' + format(target, 'x') + r':[^\n]*\bmovl\s+\$0x([0-9a-f]+), %ecx', body, re.M)
    if not target_line:
        raise ValueError('jump target does not load a constant ink setting')
    ink = int(target_line.group(1), 16)
    if ink != 4:
        raise ValueError(f'unexpected ink setting {ink}')
    parser = bridge.function_body(disassembly, PARSER)
    setter = bridge.function_body(disassembly, PIC_SETTER)
    if not re.search(r'leaq\s+0xe0\(%r15\), %rdx', parser) or SYMBOL not in parser:
        raise ValueError('missing expected parser ink field handoff')
    required_setter = (r'cvttsd2si\s+0xe0\(%rsi\), %rax', r'movq\s+%rax, 0x2d0\(%rdx\)',
                       r'movb\s+\$0x1, 0x2d8\(%rdx\)')
    if any(not re.search(pattern, setter) for pattern in required_setter):
        raise ValueError('missing expected PIC_DATAINF field handoff')
    return {'app_color_type': 2, 'app_color_name': 'Advanced B&W Photo',
            'intermediate_ink_setting': ink, 'jump_table_base': hex(base),
            'jump_target': hex(target),
            'current_setting_field_offset': '0xe0', 'pic_datainf_value_offset': '0x2d0',
            'pic_datainf_presence_flag_offset': '0x2d8',
            'limitation': 'static app-side conversion; no PPD option, ticket value, or driver ColorID is determined'}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--native-engine', type=Path, default=bridge.DEFAULT_ENGINE)
    parser.add_argument('--llvm-objdump', default='/opt/homebrew/opt/llvm/bin/llvm-objdump')
    args = parser.parse_args()
    print(json.dumps(analyze(bridge.disassemble_x86_64(args.native_engine, args.llvm_objdump)), indent=2))


if __name__ == '__main__':
    main()
