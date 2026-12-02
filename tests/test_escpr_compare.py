import hashlib
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from escpr_compare import prepare
from escprctl import QUALITY_HEADER


def source(tmp_path):
    path = tmp_path / 'source.escpr'
    path.write_bytes(b'prefix' + QUALITY_HEADER + bytes((5, 2, 0, 3, 4, 5, 3, 0, 0)) + b'opaque-raster')
    return path


def test_pair_only_changes_selected_control_and_records_hashes(tmp_path):
    src = source(tmp_path)
    out = tmp_path / 'pair'
    result = prepare(src, out, control='contrast', baseline=-25, variant=25)
    a, b = (out / 'baseline.escpr').read_bytes(), (out / 'variant.escpr').read_bytes()
    assert [(i, x, y) for i, (x, y) in enumerate(zip(a, b)) if x != y] == [(result['offset'], 231, 25)]
    assert result['baseline_sha256'] == hashlib.sha256(a).hexdigest()
    assert result['variant_sha256'] == hashlib.sha256(b).hexdigest()
    assert result['source_quality']['brightness'] == 3
    assert json.loads((out / 'comparison.json').read_text()) == result


def test_invalid_or_existing_destination_preserves_existing_data(tmp_path):
    src = source(tmp_path)
    out = tmp_path / 'pair'
    for kwargs in [dict(control='contrast', baseline=0, variant=0), dict(control='cyan'),
                   dict(control='contrast', variant=51)]:
        with pytest.raises(ValueError):
            prepare(src, out, **kwargs)
        assert not out.exists()
    out.mkdir()
    (out / 'previous').write_text('preserve')
    with pytest.raises(FileExistsError):
        prepare(src, out, control='brightness')
    assert (out / 'previous').read_text() == 'preserve'
