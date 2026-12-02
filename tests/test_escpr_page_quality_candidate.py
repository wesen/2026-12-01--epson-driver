import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import escpr_abwp_candidate as abwp
import escpr_page_quality_candidate as candidate
import escprctl


def baseline():
    return (b'prefix' + escprctl.QUALITY_HEADER + bytes((0, 1, 0, 0, 0, 0, 3, 0, 0))
            + abwp.IMAGE_PROCESSING + bytes(10) + abwp.JOB_START + bytes(22)
            + abwp.PAGE_START + candidate.PAGE_NUMBER + b'\0' + b'raster')


def test_inserted_frame_is_only_difference_and_cmy_encodes_mac_sign():
    before = baseline()
    after, offset = candidate.candidate(before, lut=7, gamma=256, duty=-3, cyan=25, magenta=-10)
    record, = escprctl.page_quality_records(after[:offset + 22])
    assert (record.color_mono, record.color_plane, record.lut, record.gamma_correct, record.print_duty) == (0, 3, 7, 256, -3)
    assert (record.r_adjustment, record.g_adjustment, record.b_adjustment) == (231, 10, 0)
    assert after[:offset] + after[offset + 22:] == before
    assert before[offset:offset + len(candidate.PAGE_NUMBER)] == candidate.PAGE_NUMBER


def test_rejects_wrong_sequence_or_existing_frame():
    before = baseline()
    inserted, _ = candidate.candidate(before, lut=0, gamma=0, duty=0)
    with pytest.raises(ValueError):
        candidate.candidate(inserted, lut=0, gamma=0, duty=0)
    with pytest.raises(ValueError, match='page-number'):
        candidate.candidate(before.replace(candidate.PAGE_NUMBER, b'garbage!!!'), lut=0, gamma=0, duty=0)


@pytest.mark.parametrize('values', [dict(lut=256, gamma=0, duty=0), dict(lut=0, gamma=-1, duty=0),
                                     dict(lut=0, gamma=0, duty=128), dict(lut=0, gamma=0, duty=0, cyan=26)])
def test_invalid_wire_values_are_rejected(values):
    with pytest.raises(ValueError):
        candidate.candidate(baseline(), **values)
