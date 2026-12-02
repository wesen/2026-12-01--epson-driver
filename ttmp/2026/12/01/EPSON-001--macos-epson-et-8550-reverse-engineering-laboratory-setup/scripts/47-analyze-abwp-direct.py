#!/usr/bin/env python3
"""Trace Advanced B&W direct values through app, PIC3 and ESC/P-R serializer."""
import argparse
import importlib.util
import json
import re
import struct
import subprocess
import tempfile
from pathlib import Path

def helper(name, path):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(path))
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

mach = helper('filter_table', '44-analyze-ui-filter-table.py')
native = helper('native_bridge', '30-analyze-epl-native-bridge.py')
PIC3 = Path('/Library/Printers/EPSON/EPSON PIC Folder/Modules/PIC3.framework/Versions/A/PIC3')
ESCP = Path('/Library/Printers/EPSON/InkjetPrinter2/Libraries/ESCPLib.framework/Versions/A/ESCPLib')
APP_SETTER = '__ZN4EPPI7Printer14SetABWPSettingEP13AbwpColorInfo'
DIRECT = '__ZN30CCacaoExtendedDirectValSetting10SetPICDataERK8PIC_DATA'
FACTORY = '__ZN21CCacaoExtendedSetting26CreateCacaoExtendedSettingEiiP12CCacaoOpenerP16CCacaoPICSetting'
FIELDS = [
    ('brightness', 0x20, 0x35, 'CCacaoExtendedABWPBrightness', 'Mobr', 'ABWPBrightness', 'SetBrightness', 0x16),
    ('contrast', 0x28, 0x36, 'CCacaoExtendedABWPContrast', 'MoCo', 'ABWPContrast', 'SetContrast', 0x1a),
    ('shadow', 0x30, 0x37, 'CCacaoExtendedABWPShadowTonality', 'ShTo', 'ABWPShadowTonality', 'SetShadowTonality', 0x1e),
    ('highlight', 0x38, 0x38, 'CCacaoExtendedABWPHighlightTonality', 'HiTo', 'ABWPHighlightTonality', 'SetHighlightTonality', 0x22),
    ('max_od', 0x40, 0x39, 'CCacaoExtendedABWPMaxOpticalDensity', 'MxOD', 'ABWPMaxOpticalDensity', 'SetMaxOpticalDensity', 0x26),
]


def analyze(engine, pic, data, nm, escp):
    app = mach.body(engine, APP_SETTER)
    factory = mach.body(pic, FACTORY)
    direct = mach.body(pic, DIRECT)
    for part in ('movq\t(%rbx), %rax', 'GetDataRange', 'IsCanSetValue', 'CCacaoOpener7SetData'):
        if part not in direct:
            raise ValueError(f'missing PIC direct-value evidence: {part}')
    ranges = mach.segments(data, cpu_type=0x1000007)
    target = mach.symbol(nm, DIRECT)
    result = []
    for name, offset, pic_id, cls, option, setting, method, parameter in FIELDS:
        handoff = r'movq\s+0x%x\(%%rbx\), %%rax(?:(?!movq\s+0x[0-9a-f]+\(%%rbx\), %%rax)[\s\S])*?movq\s+%%rax, \(%%rdx\)(?:(?!movq\s+0x[0-9a-f]+\(%%rbx\), %%rax)[\s\S])*?movl\s+\$0x%x, %%esi' % (offset, pic_id)
        if not re.search(handoff, app):
            raise ValueError(f'missing app handoff: {name}')
        constructor = f'__ZN{len(cls)}{cls}C2Ei'
        init = mach.body(pic, constructor)
        code = int.from_bytes(option.encode(), 'big')
        for part in ('CCacaoExtendedDirectValSettingC2Eihhhh', f'$0x{code:x}, 0x110(%rbx)'):
            if part not in init:
                raise ValueError(f'missing {name} constructor evidence: {part}')
        if not re.search(r'movl\s+\$0x%x, %%esi\s*\n[^\n]*%sC1Ei' % (pic_id, re.escape(cls)), factory):
            raise ValueError(f'missing {name} PIC setting ID')
        vtable = mach.symbol(nm, f'__ZTV{len(cls)}{cls}')
        actual = struct.unpack('<Q', mach.read_at(data, ranges, vtable + 16 + 0x28, 8))[0]
        if actual != target:
            raise ValueError(f'{name} overrides direct value setter')
        writer = mach.body(escp, f'__ZN17CESCPRABWPSetting{len(method)}{method}Ev')
        for part in (f'@"{setting}"', 'CSettingManager7GetData', f'mov\tw1, #0x{parameter:x}', 'SetESCPRParameterEji'):
            if part not in writer:
                raise ValueError(f'missing {name} serializer evidence: {part}')
        result.append({'field': name, 'pic_id': pic_id, 'vendor_key': 'EPIJ_' + option,
                       'filter_key': setting, 'command_parameter': parameter})
    return {'fields': result, 'limitation': 'static app/PIC3 x86_64 and serializer arm64; range checks, selected plugin, filter configuration, live ticket and printer output remain unverified'}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--engine', type=Path, default=native.DEFAULT_ENGINE)
    p.add_argument('--pic3', type=Path, default=PIC3)
    p.add_argument('--escplib', type=Path, default=ESCP)
    p.add_argument('--llvm-dir', type=Path, default=Path('/opt/homebrew/opt/llvm/bin'))
    a = p.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        thin = Path(tmp) / 'pic3-x86'
        subprocess.run(['lipo', str(a.pic3), '-thin', 'x86_64', '-output', str(thin)], check=True)
        objdump = str(a.llvm_dir / 'llvm-objdump')
        nm = subprocess.check_output([str(a.llvm_dir / 'llvm-nm'), '--defined-only', str(thin)], text=True)
        engine = native.disassemble_x86_64(a.engine, objdump)
        pic = native.disassemble_x86_64(thin, objdump)
        escp = subprocess.check_output([objdump, '--macho', '--arch=arm64', '--disassemble', str(a.escplib)], text=True)
        print(json.dumps(analyze(engine, pic, thin.read_bytes(), nm, escp), indent=2))


if __name__ == '__main__':
    main()
