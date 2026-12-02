import importlib.util
import struct
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / 'ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/44-analyze-ui-filter-table.py'
spec = importlib.util.spec_from_file_location('ui_filter_table', SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(module)


def macho_fixture():
    raw = bytearray(1024)
    struct.pack_into('<IiiIIIII', raw, 0, 0xfeedfacf, 0x100000c, 0, 6, 1, 72, 0, 0)
    struct.pack_into('<II16sQQQQiiII', raw, 32, 25, 72, b'__TEXT', 0x1000, 1024, 0, 1024, 0, 0, 0, 0)
    struct.pack_into('<QQ', raw, 0x100, 0x1200, 0x1220)
    struct.pack_into('<QQQQ', raw, 0x200, 0, 0, 0x1300, 9)
    struct.pack_into('<QQQQ', raw, 0x220, 0, 0, 0x1310, 7)
    raw[0x300:0x309] = b'EPIJ_Ink_'
    raw[0x310:0x317] = b'ColorID'
    return raw


def test_extracts_cfstring_pairs_using_segment_vm_mapping():
    assert module.extract(macho_fixture(), 0x1100, 1) == [('EPIJ_Ink_', 'ColorID')]


def test_rejects_bad_macho_and_unmapped_addresses():
    raw = macho_fixture()
    raw[0] = 0
    with pytest.raises(ValueError, match='ARM64'):
        module.segments(raw)
    with pytest.raises(ValueError, match='unmapped'):
        module.extract(macho_fixture(), 0x2000, 1)
