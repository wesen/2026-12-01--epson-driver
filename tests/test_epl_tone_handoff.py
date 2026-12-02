import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / 'ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/46-analyze-epl-tone-handoff.py'
spec = importlib.util.spec_from_file_location('epl_tone_handoff', SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(module)


def test_symbolic_tone_branches_follow_compare_and_store():
    disassembly = f'''{module.TONE}:
  1000: 48 81 fe dc 00 00 00 cmpq $0xdc, %rsi
  1007: 74 07 je 0x1010
  1009: b9 02 00 00 00 movl $0x2, %ecx
  100e: eb 05 jmp 0x1015
  1010: b9 04 00 00 00 movl $0x4, %ecx
  1015: 48 89 0a movq %rcx, (%rdx)
  1018: be 33 00 00 00 movl $0x33, %esi
  101d: ff 53 40 callq *0x40(%rbx)
'''
    assert module.trace_tone(disassembly, 220) == 4
    assert module.trace_tone(disassembly, 180) == 2
    with pytest.raises(ValueError, match='invalid branch target'):
        module.trace_tone(disassembly.replace('je 0x1010', 'je 0x1011'), 220)
