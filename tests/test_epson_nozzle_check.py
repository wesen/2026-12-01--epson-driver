import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import epson_nozzle_check as nc  # noqa: E402

NOW = time.struct_time((2026, 12, 2, 19, 5, 7, 0, 0, 0))


def test_the_exact_bytes():
    assert nc.build(NOW).hex() == (
        '0000001b0140454a4c20313238342e340a40454a4c20202020200a1b401b40'
        '1b285208000052454d4f544531' '5449080000' '07ea0c02130507' '4a53040000000000' '505003000001fe' '4e4302000000' '1b000000'
        '0d0a0d0a' '1b285208000052454d4f544531' '564902000000' '4c440000' '1b000000' '0c'
        '1b401b40' '1b285208000052454d4f544531' '4a45010000' '1b000000')


def test_rear_feeder_changes_only_the_feeder():
    a, b = nc.build(NOW), nc.build(NOW, 'rear')
    assert len(a) == len(b) and [(x, y) for x, y in zip(a, b) if x != y] == [(0xfe, 0x00)]


def test_never_cleans():
    assert b'CH\x02' not in nc.build(NOW)


def test_dry_run_sends_nothing(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(nc, 'send', lambda *a, **k: pytest.fail('sent'))
    monkeypatch.setattr(sys, 'argv', ['x', '--dry-run', '--work', str(tmp_path / 'n')])
    assert nc.main() == 0 and (tmp_path / 'n/job.escpr').exists()


def test_not_ready_sends_nothing(monkeypatch, tmp_path):
    monkeypatch.setattr(nc, 'send', lambda *a, **k: pytest.fail('sent'))
    monkeypatch.setattr(nc, 'printer_state', lambda uri: {'printer-state': 'processing'})
    monkeypatch.setattr(sys, 'argv', ['x', '--printer', 'ipps://p', '--work', str(tmp_path / 'n')])
    assert nc.main() == 1 and not (tmp_path / 'n').exists()
