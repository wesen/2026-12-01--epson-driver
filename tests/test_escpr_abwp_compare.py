import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import escpr_abwp_candidate as abwp
import escpr_abwp_compare as compare
from escprctl import QUALITY_HEADER


def source(tmp_path):
    path = tmp_path / 'color.escpr'
    path.write_bytes(b'prefix' + QUALITY_HEADER + bytes((5, 2, 0, 0, 0, 0, 3, 0, 0))
                     + abwp.IMAGE_PROCESSING + bytes(10) + abwp.JOB_START + bytes(22)
                     + abwp.PAGE_START + b'opaque-raster')
    return path


@pytest.mark.parametrize('control', list(compare.FIELDS))
def test_pair_changes_only_selected_signed_abw_field(tmp_path, control):
    src, out = source(tmp_path), tmp_path / 'pair'
    result = compare.prepare(src, out, control=control, baseline=-10, variant=10)
    first, second = (out / 'baseline.escpr').read_bytes(), (out / 'variant.escpr').read_bytes()
    offset = result['field_offset']
    assert first[:offset] == second[:offset] and first[offset + 4:] == second[offset + 4:]
    assert first[offset:offset + 4] == (-10).to_bytes(4, 'big', signed=True)
    assert second[offset:offset + 4] == (10).to_bytes(4, 'big', signed=True)
    start = result['frame_offset']
    assert first[:start] + first[start + compare.FRAME_SIZE:] == src.read_bytes()
    assert json.loads((out / 'comparison.json').read_text()) == result


def test_rejects_invalid_values_before_creating_output(tmp_path):
    src, out = source(tmp_path), tmp_path / 'pair'
    for values in [dict(control='gamma'), dict(control='shadow', baseline=0, variant=0),
                   dict(control='shadow', variant=26), dict(control='shadow', gamma=221)]:
        with pytest.raises(ValueError):
            compare.prepare(src, out, **values)
        assert not out.exists()
    out.mkdir()
    (out / 'previous').write_text('preserve')
    with pytest.raises(FileExistsError):
        compare.prepare(src, out, control='shadow')
    assert (out / 'previous').read_text() == 'preserve'
