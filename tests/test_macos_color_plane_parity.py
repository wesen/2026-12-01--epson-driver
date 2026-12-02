import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/48-analyze-color-plane-parity.py'
spec = importlib.util.spec_from_file_location('color_plane_analysis', SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def test_normalizes_only_calls_to_the_same_exception_handler():
    before = '''symbol:
   1000:\te8 0f 40 b9\tldr\tw8, [sp, #0xc]
   1004:\t22 dc fd 97\tbl\t__ZN10CException5ThrowEi
   1008:\t02 1d 00 12\tand\tw2, w8, #0xff
'''
    relocated = before.replace('22 dc fd 97', 'e7 d7 fd 97')
    assert module.decision_bytes(before) == module.decision_bytes(relocated)
    changed = relocated.replace('02 1d 00 12', '03 1d 00 12')
    assert module.decision_bytes(before) != module.decision_bytes(changed)
    other_call = relocated.replace('__ZN10CException5ThrowEi', '__ZSomeOtherFunction')
    assert module.decision_bytes(before) != module.decision_bytes(other_call)


def test_missing_decision_boundary_is_rejected():
    with pytest.raises(ValueError, match='boundary'):
        module.decision_bytes('no instructions')
