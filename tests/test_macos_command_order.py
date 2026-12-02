import importlib.util
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / 'ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/38-analyze-command-order.py'
spec = importlib.util.spec_from_file_location('command_order', SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(module)


def test_extracts_ordered_indirect_calls_and_stops_at_next_function():
    disassembly = '''__Zexample:
  100: ldr x8, [x8, #0x120]
  104: mov x0, x19
  108: blr x8
  10c: ldr x8, [x8, #0xf8]
  110: blr x8
__Znext:
  114: ldr x8, [x8, #0x130]
  118: blr x8
'''
    assert module.calls(disassembly, '__Zexample') == [0x120, 0xf8]


def test_abw_guard_requires_color_id_three_and_skips_send():
    dis = '''__ZN31CConsumerESCPRLv1CommandManager22SendABWPSettingCommandEv:
 100: adr x1, #1 ; Objc cfstring ref: @"ColorID"
 104: cmp\tw8, #0x3
 108: b.ne 0x120
 10c: bl __ZN17CESCPRABWPSetting12OnInitialize
 110: bl __ZN10CIOManager11SendCommand
 120: ret
__Znext:
'''
    assert module.abw_guard(dis) == {'setting': 'ColorID', 'required_value': 3, 'mismatch_skips_send': True}
