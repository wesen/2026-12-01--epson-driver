import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import epson_clean_head as ch  # noqa: E402


def test_the_exact_bytes():
    assert ch.build(time.struct_time((2026, 12, 2, 19, 5, 7, 0, 0, 0))).hex() == (
        '0000001b0140454a4c20313238342e340a40454a4c20202020200a1b401b40'
        '1b285208000052454d4f544531' '5449080000' '07ea0c02130507' '434802000000' '1b000000')


@pytest.mark.parametrize('words, state, code', [([], 'idle', 0), (['--yes'], 'processing', 1)])
def test_sends_nothing_without_yes_or_when_not_ready(monkeypatch, tmp_path, words, state, code):
    monkeypatch.setattr(ch, 'send', lambda *a, **k: pytest.fail('sent'))
    monkeypatch.setattr(ch, 'printer_state', lambda uri: {'printer-state': state})
    monkeypatch.setattr(sys, 'argv', ['x', '--printer', 'ipps://p', '--work', str(tmp_path / 'n'), *words])
    assert ch.main() == code and not (tmp_path / 'n').exists()


def test_sends_once(monkeypatch, tmp_path):
    sent = []
    monkeypatch.setattr(ch, 'send', lambda *a, **k: sent.append(a) or {'job_uri': 'u', 'job_id': 1})
    monkeypatch.setattr(ch, 'printer_state', lambda uri: {'printer-state': 'idle'})
    monkeypatch.setattr(ch, 'wait', lambda *a, **k: {'state': 'aborted'})
    monkeypatch.setattr(sys, 'argv', ['x', '--yes', '--printer', 'ipps://p', '--work', str(tmp_path / 'n')])
    assert ch.main() == 1 and len(sent) == 1
