#!/usr/bin/env python3
"""Extract Epson's ARM64 vendor-option to filter-setting conversion table."""
import argparse
import json
import re
import struct
import subprocess
import tempfile
from pathlib import Path

DEFAULT = Path('/Library/Printers/EPSON/InkjetPrinter2/Libraries/EPConvertManager.framework/Versions/A/EPConvertManager')
TABLE = '__ZN20CERCMUIDataConverter25sUIDataConvertOptionTableE'
VTABLE = '__ZTV20CERCMUIDataConverter'
PDF_VTABLE = '__ZTV35CERCMPDFToESCPFilterUIDataConverter'
CONVERT = '__ZN20CERCMUIDataConverter27ConvertFilterParameterValueEPK10__CFStringPxP20CERCMFilterParameter'
SETUP = '__ZN20CERCMUIDataConverter22OnSetupFilterParameterEP20CERCMFilterParameter'


def segments(data, cpu_type=0x100000c):
    if len(data) < 32:
        raise ValueError('truncated Mach-O header')
    magic, cpu, _, _, count, size, _, _ = struct.unpack_from('<IiiIIIII', data)
    if magic != 0xfeedfacf or cpu != cpu_type or 32 + size > len(data):
        raise ValueError('expected a valid thin ARM64 Mach-O' if cpu_type == 0x100000c else 'unexpected Mach-O architecture')
    result, pos, end = [], 32, 32 + size
    for _ in range(count):
        if pos + 8 > end:
            raise ValueError('truncated Mach-O load command')
        cmd, length = struct.unpack_from('<II', data, pos)
        if length < 8 or pos + length > end:
            raise ValueError('invalid Mach-O load command')
        if cmd == 0x19:
            if length < 72:
                raise ValueError('truncated Mach-O segment')
            _, _, _, vm, _, fileoff, filesize, _, _, _, _ = struct.unpack_from('<II16sQQQQiiII', data, pos)
            if fileoff + filesize > len(data):
                raise ValueError('segment exceeds file')
            result.append((vm, fileoff, filesize))
        pos += length
    return result


def read_at(data, ranges, address, size):
    for vm, fileoff, filesize in ranges:
        if vm <= address and address + size <= vm + filesize:
            return data[fileoff + address - vm:fileoff + address - vm + size]
    raise ValueError(f'unmapped Mach-O address {address:#x}')


def extract(data, table, count):
    ranges = segments(data)
    def u64(address):
        return struct.unpack('<Q', read_at(data, ranges, address, 8))[0]
    def cfstring(address):
        pointer, length = u64(address + 16), u64(address + 24)
        if length > 256:
            raise ValueError('unexpected CFString length')
        return read_at(data, ranges, pointer, length).decode('utf-8')
    return [(cfstring(u64(table + i * 16)), cfstring(u64(table + i * 16 + 8))) for i in range(count)]


def symbol(nm, name):
    match = re.search(r'^([0-9a-fA-F]+)\s+\S\s+' + re.escape(name) + r'$', nm, re.M)
    if not match:
        raise ValueError(f'missing symbol {name}')
    return int(match.group(1), 16)


def body(disassembly, name):
    match = re.search(r'^' + re.escape(name) + r':\n(.*?)(?=^__[A-Za-z0-9_].*:\n|\Z)', disassembly, re.M | re.S)
    if not match:
        raise ValueError(f'missing function {name}')
    return match.group(1)


def analyze(data, nm, disassembly):
    setup = body(disassembly, SETUP)
    conversion = body(disassembly, CONVERT)
    required = ['SendGetAvailableOptionsMessage', 'IsContain', 'GetValue', 'GetIntValue',
                'ldr\tx8, [x8, #0x60]', 'SetValue', '#0xbb0']
    if any(item not in setup for item in required):
        raise ValueError('unexpected filter setup sequence')
    table_adr = re.search(r'^\s*([0-9a-f]+):[^\n]*\badr\s+x24, #([0-9]+)', setup, re.M)
    if not table_adr or int(table_adr.group(1), 16) + int(table_adr.group(2)) != symbol(nm, TABLE):
        raise ValueError('filter setup does not reference the expected conversion table')
    names = re.findall(r'Objc cfstring ref: @"([^"]+)"', conversion)
    if names != ['ABWPGamma', 'HalftoneGamma', 'ClearInk', 'CommandType']:
        raise ValueError(f'unexpected filter value special cases: {names}')
    if re.search(r'\bstr\w*\s+[^\n]*\[x19(?:,|\])', conversion):
        raise ValueError('unexpected unconditional value write')
    ranges = segments(data)
    method = symbol(nm, CONVERT)
    for vtable in (VTABLE, PDF_VTABLE):
        target = struct.unpack('<Q', read_at(data, ranges, symbol(nm, vtable) + 16 + 0x60, 8))[0]
        if target != method:
            raise ValueError(f'{vtable} overrides the value converter')
    pairs = extract(data, symbol(nm, TABLE), 0xbb0 // 16)
    if ('EPIJ_Ink_', 'ColorID') not in pairs:
        raise ValueError('missing expected ink option mapping')
    return {'architecture': 'arm64', 'pair_count': len(pairs),
            'ink_mapping': ['EPIJ_Ink_', 'ColorID'],
            'abwp_mappings': [list(pair) for pair in pairs if pair[1].startswith('ABWP')],
            'conversion_special_cases': names,
            'limitation': 'static converter behavior when option is available and present; actual print ticket, chosen runtime class, and complete job remain unverified'}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--binary', type=Path, default=DEFAULT)
    p.add_argument('--llvm-dir', type=Path, default=Path('/opt/homebrew/opt/llvm/bin'))
    a = p.parse_args()
    with tempfile.TemporaryDirectory() as directory:
        thin = Path(directory) / 'convert-arm64'
        subprocess.run(['lipo', str(a.binary), '-thin', 'arm64', '-output', str(thin)], check=True)
        nm = subprocess.check_output([str(a.llvm_dir / 'llvm-nm'), '--defined-only', str(thin)], text=True)
        dis = subprocess.check_output([str(a.llvm_dir / 'llvm-objdump'), '--macho', '--arch=arm64', '--disassemble', str(thin)], text=True)
        print(json.dumps(analyze(thin.read_bytes(), nm, dis), indent=2))


if __name__ == '__main__':
    main()
