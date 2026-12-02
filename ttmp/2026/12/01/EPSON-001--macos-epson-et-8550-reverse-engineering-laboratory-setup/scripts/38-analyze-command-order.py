#!/usr/bin/env python3
"""Resolve ET-8550 macOS command-manager virtual calls by static analysis."""
import json
import re
import subprocess
import tempfile
from pathlib import Path

LIB = Path('/Library/Printers/EPSON/InkjetPrinter2/Libraries/ESCPLib.framework/Versions/A/ESCPLib')
OBJDUMP = '/opt/homebrew/opt/llvm/bin/llvm-objdump'
NM = '/opt/homebrew/opt/llvm/bin/llvm-nm'
PREFIX = '__ZN31CConsumerESCPRLv5CommandManager'


def calls(disassembly: str, symbol: str) -> list[int]:
    match = re.search(r'^' + re.escape(symbol) + r':\n(.*?)(?=^__\S+:\n|\Z)', disassembly, re.M | re.S)
    if not match:
        raise ValueError(f'missing function {symbol}')
    return [int(value, 16) for value in re.findall(r'ldr\s+x8, \[x8, #0x([0-9a-f]+)\]\s*\n(?:.*\n){0,2}?.*blr\s+x8', match.group(1))]


def abw_guard(disassembly: str) -> dict[str, object]:
    symbol = '__ZN31CConsumerESCPRLv1CommandManager22SendABWPSettingCommandEv'
    match = re.search(r'^' + re.escape(symbol) + r':\n(.*?)(?=^__\S+:\n|\Z)', disassembly, re.M | re.S)
    if not match:
        raise ValueError('missing Advanced B&W sender')
    body = match.group(1)
    required = ('@"ColorID"', 'cmp\tw8, #0x3', 'b.ne',
                '__ZN17CESCPRABWPSetting12OnInitialize', '__ZN10CIOManager11SendCommand')
    if any(part not in body for part in required):
        raise ValueError('incomplete Advanced B&W guard evidence')
    compare = re.search(r'cmp\s+w8, #0x3\s*\n\s*([0-9a-f]+):[^\n]*b\.ne\s+0x([0-9a-f]+)', body)
    send = re.search(r'^\s*([0-9a-f]+):[^\n]*bl\s+__ZN10CIOManager11SendCommand', body, re.M)
    if not compare or not send or int(compare.group(2), 16) <= int(send.group(1), 16):
        raise ValueError('Advanced B&W mismatch branch does not skip send')
    return {'setting': 'ColorID', 'required_value': 3, 'mismatch_skips_send': True}


def main() -> None:
    with tempfile.TemporaryDirectory(prefix='epson-command-order-') as tmp:
        thin = Path(tmp) / 'ESCPLib'
        subprocess.run(['lipo', str(LIB), '-thin', 'arm64', '-output', str(thin)], check=True)
        symbols = subprocess.check_output([NM, '--demangle', '--defined-only', str(thin)], text=True)
        addresses = {}
        for line in symbols.splitlines():
            match = re.match(r'([0-9a-f]+)\s+\S\s+(.+)', line)
            if match:
                addresses[int(match.group(1), 16)] = match.group(2)
        vtable = next(addr for addr, name in addresses.items() if name == 'vtable for CConsumerESCPRLv5CommandManager')
        section = subprocess.check_output(['otool', '-v', '-s', '__DATA_CONST', '__const', str(thin)], text=True)
        words = {}
        for line in section.splitlines():
            match = re.match(r'^([0-9a-f]{16})\s+((?:[0-9a-f]{8}\s*)+)$', line.strip())
            if not match:
                continue
            addr = int(match.group(1), 16)
            values = match.group(2).split()
            for i in range(0, len(values) - 1, 2):
                words[addr + 4*i] = int(values[i], 16) | (int(values[i+1], 16) << 32)
        dis = subprocess.check_output([OBJDUMP, '--macho', '--arch=arm64', '--disassemble', str(thin)], text=True)
        result = {}
        for name, mangled in [('job', PREFIX + '24SendJobInitializeCommandEv'), ('page', PREFIX + '25SendPageInitializeCommandEv')]:
            sequence = []
            for slot in calls(dis, mangled):
                target = words.get(vtable + 16 + slot)
                if target not in addresses:
                    raise ValueError(f'unresolved {name} slot {slot:#x}, address {target!r}')
                sequence.append({'vtable_offset': hex(slot), 'target': addresses[target]})
            result[name] = sequence
        if not any('SendABWPSettingCommand' in row['target'] for row in result['job']):
            raise ValueError('B&W sender missing from job sequence')
        if not any('SendPageQualityCommand' in row['target'] for row in result['page']):
            raise ValueError('page quality sender missing from page sequence')
        print(json.dumps({'vtable': hex(vtable), 'virtual_calls': result, 'abw_guard': abw_guard(dis),
                          'limitation': 'static dispatch and ABW guard only; UI mapping and wire output require separate verification'}, indent=2))


if __name__ == '__main__':
    main()
