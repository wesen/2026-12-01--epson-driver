import sys
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import escpr_abwp_candidate as candidate
import escprctl


def stream():
    return (b'header' + escprctl.QUALITY_HEADER + bytes((5, 2, 0, 0, 0, 0, 3, 0, 0))
            + candidate.IMAGE_PROCESSING + b'\0' * 10 + candidate.JOB_START + b'\0' * 22
            + candidate.PAGE_START + b'raster-data')


def test_candidate_inserts_one_complete_frame_before_job_start():
    original = stream()
    result, offset = candidate.candidate(original, gamma=200, brightness=-25, shadow=5, circle_x=-2)
    assert result[offset:offset + len(escprctl.ABWP_HEADER)] == escprctl.ABWP_HEADER
    assert result[:offset] + result[offset + 46:] == original
    assert result[offset + 46:offset + 46 + len(candidate.JOB_START)] == candidate.JOB_START
    record = escprctl.abwp_records(result)[0]
    assert (record.gamma, record.brightness, record.shadow_tonality, record.circle_x) == (200, -25, 5, -2)


@pytest.mark.parametrize('mutate', [
    lambda value: value.replace(candidate.IMAGE_PROCESSING, b'not-seti'),
    lambda value: value.replace(candidate.JOB_START, b'not-setj'),
    lambda value: value.replace(candidate.PAGE_START, b'not-page'),
    lambda value: value.replace(candidate.PAGE_START, escprctl.ABWP_HEADER + b'\0' * 36 + candidate.PAGE_START),
    lambda value: value.replace(escprctl.QUALITY_HEADER, escprctl.QUALITY_HEADER + b'\0' * 9 + escprctl.QUALITY_HEADER),
])
def test_candidate_rejects_unexpected_or_ambiguous_header(mutate):
    with pytest.raises(ValueError):
        candidate.candidate(mutate(stream()))


def test_candidate_rejects_invalid_controls():
    with pytest.raises(ValueError, match='gamma'):
        candidate.candidate(stream(), gamma=221)
    with pytest.raises(ValueError, match='brightness'):
        candidate.candidate(stream(), brightness=26)


def test_cli_does_not_overwrite_existing_output(tmp_path):
    source, destination = tmp_path / 'input', tmp_path / 'output'
    source.write_bytes(stream())
    destination.write_bytes(b'keep this')
    result = subprocess.run([sys.executable, str(ROOT / 'tools/escpr_abwp_candidate.py'),
                             '--input', str(source), '--output', str(destination)], capture_output=True)
    assert result.returncode != 0
    assert destination.read_bytes() == b'keep this'
