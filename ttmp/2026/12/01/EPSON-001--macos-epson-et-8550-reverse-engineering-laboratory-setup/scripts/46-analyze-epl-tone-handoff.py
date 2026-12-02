#!/usr/bin/env python3
"""Trace x86_64 Print Layout gamma through PIC3's B&W Tone table."""
import argparse
import importlib.util
import json
import re
import struct
import subprocess
import tempfile
from pathlib import Path

def helper(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

mach = helper('filter_table', '44-analyze-ui-filter-table.py')
native = helper('native_bridge', '30-analyze-epl-native-bridge.py')
TONE = '__ZN4EPPI7Printer18SetABWPToneSettingEl'
ABWP = '__ZN4EPPI7Printer14SetABWPSettingEP13AbwpColorInfo'
PIC_CTOR = '__ZN22CCacaoExtendedABWPToneC2Ei'
PIC_CONVERT = '__ZN21CCacaoExtendedSetting23ConvertCacaoDataFromPICERx'
PIC3 = Path('/Library/Printers/EPSON/EPSON PIC Folder/Modules/PIC3.framework/Versions/A/PIC3')


def trace_tone(disassembly, gamma):
    tone = mach.body(disassembly, TONE)
    lines = []
    for match in re.finditer(r'^\s*([0-9a-f]+):\s*(?:[0-9a-f]{2}\s+)+(\w+)\s+([^\n#]+)', tone, re.M):
        lines.append((int(match.group(1), 16), match.group(2), match.group(3).strip()))
    positions = {address: index for index, (address, _, _) in enumerate(lines)}
    start = next((i for i, (_, op, args) in enumerate(lines) if op == 'cmpq' and args.endswith(', %rsi')), None)
    if start is None or not re.search(r'movl\s+\$0x33, %esi', tone) or not re.search(r'callq\s+\*0x40\(%rbx\)', tone):
        raise ValueError('missing PIC tone-setting dispatch')
    pc, cmp_value, choice = start, None, None
    for _ in range(100):
        _, op, args = lines[pc]
        if op == 'cmpq' and args.endswith(', %rsi'):
            cmp_value = gamma - int(args.split(',')[0][1:], 0)
        elif op == 'movl' and args.endswith(', %ecx'):
            choice = int(args.split(',')[0][1:], 0)
        elif op == 'movq' and args == '%rcx, (%rdx)':
            if choice is None:
                raise ValueError('tone value was not initialized')
            return choice
        elif op in ('je', 'jne', 'jle', 'jmp'):
            if op != 'jmp' and cmp_value is None:
                raise ValueError('branch without gamma comparison')
            take = op == 'jmp' or (op == 'je' and cmp_value == 0) or (op == 'jne' and cmp_value != 0) or (op == 'jle' and cmp_value <= 0)
            if take:
                try:
                    pc = positions[int(args, 0)]
                except (KeyError, ValueError) as exc:
                    raise ValueError('invalid branch target') from exc
                continue
        pc += 1
    raise ValueError('tone conversion did not reach PIC store')


def analyze(engine_dis, pic_data, pic_dis, pic_nm):
    setter = mach.body(engine_dis, ABWP)
    if not re.search(r'movq\s+0x18\(%rbx\), %rsi', setter) or TONE not in setter:
        raise ValueError('missing gamma to tone-setter handoff')
    ctor = mach.body(pic_dis, PIC_CTOR)
    if '_kToneTable' not in ctor or not re.search(r'\$0x4d6f476d, 0x110\(%rbx\)', ctor):
        raise ValueError('missing PIC B&W Tone table and MoGm identifier')
    convert = mach.body(pic_dis, PIC_CONVERT)
    for item in ('GetAllDataRange', '0x108(%rbx)', '0x8(%rax)', 'cmpq\t%rdi, %rdx', 'movq\t(%rsi), %rax', 'movq\t%rax, (%r14)', 'addq\t$0x10, %rsi'):
        if item not in convert:
            raise ValueError(f'missing PIC table conversion evidence: {item}')
    address = mach.symbol(pic_nm, '_kToneTable')
    ranges = mach.segments(pic_data, cpu_type=0x1000007)
    raw = mach.read_at(pic_data, ranges, address, 6 * 16)
    entries = [struct.unpack_from('<qi', raw, index * 16) for index in range(6)]
    if entries[-1][1] != -1:
        raise ValueError('missing PIC Tone table sentinel')
    pic_to_ppd = {pic: ppd for ppd, pic in entries[:-1]}
    if len(pic_to_ppd) != 5:
        raise ValueError('duplicate PIC Tone table entries')
    mapped = {}
    for gamma in (160, 180, 200, 220, 240):
        pic = trace_tone(engine_dis, gamma)
        if pic not in pic_to_ppd:
            raise ValueError(f'PIC tone {pic} missing from mapping')
        mapped[str(gamma)] = {'pic_tone': pic, 'ppd_tone': pic_to_ppd[pic]}
    return {'gamma_to_tone': mapped, 'vendor_identifier': 'MoGm',
            'limitation': 'static x86_64 method and PIC3 table; live plugin, ticket and physical print remain unverified'}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--engine', type=Path, default=native.DEFAULT_ENGINE)
    p.add_argument('--pic3', type=Path, default=PIC3)
    p.add_argument('--llvm-dir', type=Path, default=Path('/opt/homebrew/opt/llvm/bin'))
    args = p.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        thin = Path(temp) / 'pic3-x86'
        subprocess.run(['lipo', str(args.pic3), '-thin', 'x86_64', '-output', str(thin)], check=True)
        objdump = str(args.llvm_dir / 'llvm-objdump')
        dis = native.disassemble_x86_64
        nm = subprocess.check_output([str(args.llvm_dir / 'llvm-nm'), '--defined-only', str(thin)], text=True)
        print(json.dumps(analyze(dis(args.engine, objdump), thin.read_bytes(), dis(thin, objdump), nm), indent=2))


if __name__ == '__main__':
    main()
