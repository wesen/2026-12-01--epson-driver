import sys
from pathlib import Path

import pytest
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import epson_print as ep


def parse(*words):
    return ep.parser().parse_args(['photo.jpg', *words])


def test_bw_settings_use_the_command_fields():
    args = parse('--bw', '--brightness', '5', '--max-density', '-50', '--horizontal', '-75', '--tone', 'light', '--highlight-point', 'full-page')
    assert ep.bw_settings(args) == {'brightness': 5, 'density': -50, 'circle_x': -75, 'gamma': 160, 'highlight_point': 2}


def test_bw_settings_need_bw():
    with pytest.raises(ValueError, match='--bw'):
        ep.bw_settings(parse('--contrast', '5'))


@pytest.mark.parametrize('words', [('--contrast', '26'), ('--max-density', '1'), ('--vertical', '76'), ('--brightness', '1.5'), ('--highlight-point', 'maybe')])
def test_bad_values_are_refused(words):
    with pytest.raises(SystemExit):
        parse('--bw', *words)


def test_highlight_point_on_is_1():
    assert ep.bw_settings(parse('--bw', '--highlight-point', 'on')) == {'highlight_point': 1}


def test_zero_is_kept_as_a_setting():
    assert ep.bw_settings(parse('--bw', '--contrast', '0')) == {'contrast': 0}


def test_landscape_photos_are_turned(tmp_path):
    for size, turn in (((30, 20), 90), ((20, 30), 0), ((20, 20), 0)):
        Image.new('RGB', size).save(tmp_path / 'p.png')
        assert ep.rotation_for(tmp_path / 'p.png') == turn


@pytest.mark.parametrize('state,reason', [
    ({'printer-state': 'idle', 'printer-state-reasons': 'none', 'queued-job-count': '0'}, None),
    ({'printer-state': 'idle', 'printer-state-reasons': 'marker-supply-low-warning', 'queued-job-count': '0'}, None),
    ({'printer-state': 'idle', 'printer-state-reasons': 'none,media-empty-error'}, 'media-empty'),
    ({'printer-state': 'idle', 'printer-state-reasons': 'media-needed-warning,media-empty-warning'}, 'media-needed'),
    ({'printer-state': 'processing'}, 'processing'),
    ({'printer-state': 'idle', 'queued-job-count': '2'}, '2 job'),
    ({}, 'did not answer')])
def test_printer_readiness(state, reason):
    got = ep.not_ready(state)
    assert got is None if reason is None else reason in got


def test_completed_without_a_page_is_not_success():
    assert ep.verdict({'state': 'completed', 'job_impressions_completed': '1'})[0]
    for status in ({'state': 'completed', 'job_impressions_completed': '0'}, {'state': 'completed'}, {'state': 'aborted'}, {'state': 'processing'}):
        assert not ep.verdict(status)[0]


def test_waits_until_the_job_ends(monkeypatch, tmp_path, capsys):
    answers = iter([{'state': 'processing'}, {'state': 'completed', 'job_impressions_completed': '1'}])
    monkeypatch.setattr(ep, 'operate', lambda *a: next(answers))
    monkeypatch.setattr(ep.time, 'sleep', lambda s: None)
    monkeypatch.setattr(ep, 'printer_state', lambda uri: {'printer-state-reasons': 'media-empty-warning'})
    assert ep.wait('ipps://p/jobs/1', tmp_path, 'ipps://p')['state'] == 'completed'
    assert 'needs paper' in capsys.readouterr().out


def test_nothing_is_built_or_sent_when_the_printer_is_busy(monkeypatch, tmp_path, capsys):
    photo = tmp_path / 'p.png'
    Image.new('RGB', (20, 30)).save(photo)
    monkeypatch.setattr(sys, 'argv', ['epson_print.py', str(photo), '--printer', 'ipps://p/ipp/print'])
    monkeypatch.setattr(ep, 'printer_state', lambda uri: {'printer-state': 'processing'})
    for name in ('make_job', 'send'):
        monkeypatch.setattr(ep, name, lambda *a, **k: pytest.fail('must not run'))
    assert ep.main() == 1 and 'processing' in capsys.readouterr().err


def test_every_paper_and_size_is_known_to_the_builder():
    import epson_native, epson_submit
    assert set(ep.PAPERS.values()) <= set(epson_native.MEDIA_TYPES)
    assert all(epson_native.PAGE_SIZES[s][2] in epson_submit.MEDIA for s in ep.SIZES.values())
    assert all(p in ep.PAPERS and s in ep.SIZES for p, s in ep.TESTED)


@pytest.mark.parametrize('words', [('--paper', 'plain'), ('--size', 'a3')])
def test_papers_not_offered_are_refused(words):
    with pytest.raises(SystemExit):
        parse(*words)


def test_a_few_failed_checks_in_a_row_are_retried(monkeypatch, tmp_path):
    monkeypatch.setattr(ep.time, 'sleep', lambda s: None)
    monkeypatch.setattr(ep, 'printer_state', lambda uri: {})
    for failures, works in ((5, True), (6, False)):
        answers = iter([ValueError('no answer')] * failures + [{'state': 'completed'}])

        def check(*a):
            answer = next(answers)
            if isinstance(answer, Exception): raise answer
            return answer

        monkeypatch.setattr(ep, 'operate', check)
        if works:
            assert ep.wait('ipps://p/jobs/1', tmp_path, 'ipps://p')['state'] == 'completed'
        else:
            with pytest.raises(ValueError):
                ep.wait('ipps://p/jobs/1', tmp_path, 'ipps://p')


def test_paper_number_changes_one_byte():
    from escprctl import QUALITY_HEADER, quality_record
    data = b'start' + QUALITY_HEADER + bytes([5, 2, 0, 0, 0, 0, 3, 0, 0]) + b'end'
    changed = ep.set_paper_number(data, 25)
    assert quality_record(changed).media_type_id == 25
    assert [(a, b) for a, b in zip(data, changed) if a != b] == [(5, 25)] and len(changed) == len(data)


def test_bw_is_refused_where_epson_does_not_allow_it():
    with pytest.raises(ValueError, match='does not allow'):
        ep.bw_settings(parse('--bw', '--paper', 'photo-quality-ink-jet'))
    ep.bw_settings(parse('--bw', '--paper', 'velvet-fine-art'))


def test_mac_numbers_and_no_bw_name_offered_papers():
    assert set(ep.MAC_NUMBERS) <= set(ep.PAPERS) and ep.NO_BW <= set(ep.PAPERS)


def test_one_direction_changes_one_byte():
    data = b'x' + ep.JOB_START + bytes(22) + b'end'
    changed = ep.set_one_direction(data)
    assert [i for i, (a, b) in enumerate(zip(data, changed)) if a != b] == [1 + len(ep.JOB_START) + 21] and len(changed) == len(data)
    with pytest.raises(ValueError):
        ep.set_one_direction(changed)
