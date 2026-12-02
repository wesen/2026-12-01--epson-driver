#!/usr/bin/env python3
"""Recover the ARM64 Epson B&W Tone conversion and gamma serializer."""
import argparse
import importlib.util
import json
import re
import subprocess
import tempfile
from pathlib import Path

HELPER = Path(__file__).with_name('44-analyze-ui-filter-table.py')
spec = importlib.util.spec_from_file_location('ui_filter_table', HELPER)
assert spec and spec.loader
mach = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mach)

CONVERT = '__ZN20CERCMUIDataConverter36ConvertFilterABWPGammaParameterValueEPx'
SERIALIZE = '__ZN17CESCPRABWPSetting8SetGammaEv'
ESCP = Path('/Library/Printers/EPSON/InkjetPrinter2/Libraries/ESCPLib.framework/Versions/A/ESCPLib')


def analyze(data, disassembly, escp_disassembly):
    convert = mach.body(disassembly, CONVERT)
    for required in ('ldr\tx8, [x1]', 'cmp\tx8, #0x4', 'b.hi', 'ldrb\tw11, [x9, x8]',
                     'add\tx10, x10, x11, lsl #2', 'br\tx10', 'str\tx8, [x1]'):
        if required not in convert:
            raise ValueError(f'missing gamma conversion instruction: {required}')
    def adr(register):
        match = re.search(r'^\s*([0-9a-f]+):[^\n]*\badr\s+' + register + r', #([0-9]+)', convert, re.M)
        if not match:
            raise ValueError(f'missing {register} address')
        return int(match.group(1), 16) + int(match.group(2))
    table, base = adr('x9'), adr('x10')
    offsets = mach.read_at(data, mach.segments(data), table, 5)
    mapping = {}
    for index, offset in enumerate(offsets):
        target = base + offset * 4
        match = re.search(r'^\s*' + format(target, 'x') + r':[^\n]*mov\s+w0, #0x0\s*\n[^\n]*mov\s+w8, #0x([0-9a-f]+)\s*\n[^\n]*\b(b\s+0x[0-9a-f]+|str\s+x8, \[x1\])', convert, re.M)
        if not match:
            raise ValueError(f'unexpected branch target for Tone {index}')
        if match.group(2).startswith('b'):
            destination = int(match.group(2).split('0x')[1], 16)
            if not re.search(r'^\s*' + format(destination, 'x') + r':[^\n]*str\s+x8, \[x1\]', convert, re.M):
                raise ValueError(f'Tone {index} does not reach the gamma store')
        mapping[str(index)] = int(match.group(1), 16)
    serializer = mach.body(escp_disassembly, SERIALIZE)
    for required in ('@"ABWPGamma"', 'CSettingManager7GetData', 'ldr\tw2, [sp, #0xc]',
                     'mov\tw1, #0x12', 'CESCPRCommand17SetESCPRParameter'):
        if required not in serializer:
            raise ValueError(f'missing gamma serializer instruction: {required}')
    return {'tone_to_gamma': mapping, 'table_address': hex(table), 'branch_base': hex(base),
            'serializer_setting': 'ABWPGamma', 'serializer_parameter': 18,
            'limitation': 'static ARM64 driver conversion; Print Layout slider handoff and a complete q-setb job are not yet observed'}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--converter', type=Path, default=mach.DEFAULT)
    p.add_argument('--escplib', type=Path, default=ESCP)
    p.add_argument('--llvm-objdump', default='/opt/homebrew/opt/llvm/bin/llvm-objdump')
    args = p.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        thin = Path(tmp) / 'converter-arm64'
        subprocess.run(['lipo', str(args.converter), '-thin', 'arm64', '-output', str(thin)], check=True)
        def disassemble(binary):
            return subprocess.check_output([args.llvm_objdump, '--macho', '--arch=arm64', '--disassemble', str(binary)], text=True)
        print(json.dumps(analyze(thin.read_bytes(), disassemble(thin), disassemble(args.escplib)), indent=2))


if __name__ == '__main__':
    main()
