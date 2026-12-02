import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import escpr_abwp_candidate as candidate
import escpr_abwp_full as full
import escprctl

PAGE_NUMBER = b'\x1bp\x01\x00\x00\x00setn\x00'


def stream(width=3060, height=3960):
    setj = width.to_bytes(4, 'big') + height.to_bytes(4, 'big') + bytes(14)
    return (b'header' + escprctl.QUALITY_HEADER + bytes((0, 1, 0, 0, 0, 0, 3, 0, 0))
            + candidate.IMAGE_PROCESSING + bytes(10) + candidate.JOB_START + setj
            + candidate.PAGE_START + PAGE_NUMBER + b'raster-data')


def test_adds_all_five_commands_in_order_and_keeps_the_rest():
    result = full.build(stream(), contrast=10)
    order = [result.index(name) for name in (b'setb', b'\x04\x00\x00\x00seti', b'setm', b'chku', b'setj', b'sttp')]
    assert order == sorted(order)
    page = result.index(b'\x1bp\x0c\x00\x00\x00setq')
    assert result.index(b'sttp') < page < result.index(b'setn')
    assert result[page + 10:page + 22] == bytes((0, 3, 7, 0, 220, 0)) + bytes(6)
    assert escprctl.abwp_records(result)[0].contrast == 10
    assert result.endswith(b'raster-data')
    assert len(result) == len(stream()) + 46 + 14 + 17 + 12 + 22


def test_unknown_paper_size_is_rejected():
    with pytest.raises(ValueError, match='paper-size'):
        full.build(stream(width=1000, height=1000))


def test_4x6_paper_is_number_10():
    result = full.build(stream(width=1440, height=2160))
    assert b'setm' + bytes((10, 0, 0, 0x63, 0, 0, 0)) in result


def test_color_job_has_no_bw_command_and_uses_lut_6():
    result = full.build(stream(), bw=False)
    page = result.index(b'\x1bp\x0c\x00\x00\x00setq')
    assert escprctl.abwp_records(result) == [] and result[page + 12] == 6
    with pytest.raises(ValueError, match='B&W job'):
        full.build(stream(), bw=False, contrast=1)
