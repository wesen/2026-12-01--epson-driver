import importlib.util
import sys
import re
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
spec = importlib.util.spec_from_file_location("epson_native", ROOT / "tools" / "epson_native.py")
module = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(module)


def test_cmy_mode_makes_native_patch_explicit():
    assert module.resolve_cmy_mode((0, 0, 0), (25, 0, 0)) == "native-p-setq"
    assert module.resolve_cmy_mode((0, -25, 0), (0, 0, 0)) == "local-render"


def test_cmy_mode_rejects_double_adjustment():
    with pytest.raises(ValueError, match="either local"):
        module.resolve_cmy_mode((1, 0, 0), (1, 0, 0))


def test_local_adjustment_composites_before_rendering(tmp_path, monkeypatch):
    from PIL import Image
    source = tmp_path / "alpha.png"
    Image.new("RGBA", (1, 1), (0, 0, 0, 0)).save(source)
    monkeypatch.setattr(module.subprocess, "run", lambda *args, **kwargs: None)
    module.build(source, tmp_path / "evidence", 0, 0, 0, cyan=1)
    with Image.open(tmp_path / "evidence/local-source-srgb.png") as normalized:
        assert normalized.getpixel((0, 0)) == (255, 255, 255)
    with Image.open(tmp_path / "evidence/local-adjusted.png") as adjusted:
        assert adjusted.getpixel((0, 0)) == (252, 255, 255)


def test_printer_operation_requires_uri_before_build(tmp_path, monkeypatch):
    monkeypatch.delenv("EPS_PRINTER_URI", raising=False)
    monkeypatch.setattr(sys, "argv", ["epson_native", "--input", "photo.jpg", "--evidence", str(tmp_path), "--confirm-submit"])
    monkeypatch.setattr(module, "build", lambda *args, **kwargs: pytest.fail("must validate URI before building"))
    with pytest.raises(SystemExit) as exc:
        module.main()
    assert exc.value.code == 2


def test_native_builder_inserts_experimental_abwp_into_filter_output(tmp_path, monkeypatch):
    import escpr_abwp_candidate as abwp
    import escprctl
    baseline = (b'header' + escprctl.QUALITY_HEADER + bytes((5, 2, 0, 0, 0, 0, 3, 0, 0))
                + abwp.IMAGE_PROCESSING + b'\0' * 10 + abwp.JOB_START + b'\0' * 22
                + abwp.PAGE_START + b'raster')
    evidence = tmp_path / 'evidence'
    def fake_run(command, **kwargs):
        if str(command[0]) == str(module.CAPTURE):
            out = evidence / 'filter-output'
            out.mkdir(parents=True, exist_ok=True)
            (out / 'output.escpr').write_bytes(baseline)
    monkeypatch.setattr(module.subprocess, 'run', fake_run)
    stream = module.build(tmp_path / 'photo.png', evidence, 0, 0, 0,
                          abwp={'gamma': 200, 'brightness': -5})
    data = stream.read_bytes()
    frame = escprctl.abwp_records(data)[0]
    assert (frame.gamma, frame.brightness) == (200, -5)
    assert data[:frame.offset] + data[frame.offset + 46:] == baseline


def test_invalid_abwp_settings_fail_before_filter_build(tmp_path, monkeypatch):
    monkeypatch.setattr(module.subprocess, 'run', lambda *a, **k: pytest.fail('must validate B&W settings first'))
    with pytest.raises(ValueError, match='gamma'):
        module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, abwp={'gamma': 221})


def test_existing_candidate_rejects_rebuild_before_filter_runs(tmp_path, monkeypatch):
    path = tmp_path / 'out/filter-output/output-abwp-candidate.escpr'
    path.parent.mkdir(parents=True)
    path.write_bytes(b'previous candidate')
    monkeypatch.setattr(module.subprocess, 'run', lambda *a, **k: pytest.fail('must preserve prior output'))
    with pytest.raises(FileExistsError):
        module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, abwp={})
    assert path.read_bytes() == b'previous candidate'


def test_abwp_grayscale_raster_is_explicit_and_preserves_alpha_composite(tmp_path, monkeypatch):
    from PIL import Image
    import escpr_abwp_candidate as abwp
    import escprctl
    source = tmp_path / 'photo.png'
    image = Image.new('RGBA', (2, 1))
    image.putdata([(255, 0, 0, 255), (0, 0, 0, 0)])
    image.save(source)
    evidence = tmp_path / 'evidence'
    baseline = (b'header' + escprctl.QUALITY_HEADER + bytes((5, 2, 0, 0, 0, 0, 3, 0, 0))
                + abwp.IMAGE_PROCESSING + b'\0' * 10 + abwp.JOB_START + b'\0' * 22
                + abwp.PAGE_START + b'raster')
    def fake_run(command, **kwargs):
        if str(command[0]) == str(module.CAPTURE):
            out = evidence / 'filter-output'
            out.mkdir(parents=True, exist_ok=True)
            (out / 'output.escpr').write_bytes(baseline)
    monkeypatch.setattr(module.subprocess, 'run', fake_run)
    module.build(source, evidence, 0, 0, 0, abwp={}, abw_raster='grayscale')
    with Image.open(evidence / 'abwp-grayscale-source.png') as gray:
        first, second = list(gray.getdata())
    assert first[0] == first[1] == first[2]
    assert second == (255, 255, 255)


def test_grayscale_raster_requires_abwp_mode(tmp_path, monkeypatch):
    monkeypatch.setattr(module.subprocess, 'run', lambda *a, **k: pytest.fail('must reject before building'))
    with pytest.raises(ValueError, match='requires experimental'):
        module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, abw_raster='grayscale')


def test_mono_mode_sets_grayscale_renderer_and_filter_input(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(module.subprocess, 'run', lambda command, **kw: calls.append((command, kw)))
    module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, ink_mode='mono')
    assert calls[0][0][-2:] == ['--ink-mode', 'mono']
    assert str(tmp_path / 'out/filter-input.gray') in calls[0][0]
    assert calls[1][1]['env']['EPS_INK'] == 'MONO'


def test_mono_rejects_experimental_abwp_before_filter(tmp_path, monkeypatch):
    monkeypatch.setattr(module.subprocess, 'run', lambda *a, **k: pytest.fail('must reject before building'))
    with pytest.raises(ValueError, match='requires color ink mode'):
        module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, ink_mode='mono', abwp={})


def test_borderless_photo_geometry_is_passed_to_renderer_and_filter(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(module.subprocess, 'run', lambda command, **kw: calls.append((command, kw)))
    module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, page_size='T4X6FULL', inset_mm=5)
    assert calls[0][0][-12:] == ['--width', '1440', '--height', '2160', '--inset-mm', '5', '--sizing', 'fit', '--rotation', '0', '--dpi', '360']
    assert calls[1][1]['env']['EPS_PAGE_SIZE'] == 'T4X6FULL'


@pytest.mark.parametrize(('page_size', 'width', 'height', 'media'), [
    ('A4', 5784, 8250, 'iso_a4_210x297mm'),
    ('4X6FULL', 2712, 4152, 'na_index-4x6_4x6in'),
])
def test_bordered_sizes_match_et8550_ppd_and_ipp(tmp_path, monkeypatch, page_size, width, height, media):
    ppd = (ROOT / 'upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd').read_text()
    area = re.search(r'^\*ImageableArea ' + page_size + r'/[^:]+: "([^"]+)"', ppd, re.MULTILINE)
    assert area is not None
    left, bottom, right, top = map(float, area.group(1).split())
    assert (width, height) == (round((right - left) * 10), round((top - bottom) * 10))
    calls = []
    monkeypatch.setattr(module.subprocess, 'run', lambda command, **kw: calls.append((command, kw)))
    module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, page_size=page_size, resolution=720)
    assert calls[0][0][-12:] == ['--width', str(width), '--height', str(height), '--inset-mm', '0', '--sizing', 'fit', '--rotation', '0', '--dpi', '720']
    assert calls[1][1]['env']['EPS_RESOLUTION'] == '720'
    assert calls[1][1]['env']['EPS_PAGE_SIZE'] == page_size
    assert module.PAGE_SIZES[page_size][2] == media


def test_layout_options_reach_renderer(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(module.subprocess, 'run', lambda command, **kw: calls.append(command))
    module.build(tmp_path / 'photo.png', tmp_path / 'out', 0, 0, 0, sizing='fill', rotation=90, preview=True)
    assert calls[0][-8:] == ['--sizing', 'fill', '--rotation', '90', '--dpi', '360', '--preview', str(tmp_path / 'out/raster-preview.png')]


def test_photo_cli_submits_matching_ipp_media(tmp_path, monkeypatch, capsys):
    captured = {}
    monkeypatch.setattr(sys, 'argv', ['epson_native', '--input', 'photo.jpg', '--evidence', str(tmp_path),
                                     '--page-size', 'T4X6FULL', '--printer-uri', 'ipp://printer/ipp/print',
                                     '--confirm-submit'])
    monkeypatch.setattr(module, 'build', lambda *a, **k: tmp_path / 'job.escpr')
    def fake_send(*args, **kwargs):
        captured.update(kwargs)
        return {'submission': 'accepted'}
    monkeypatch.setattr(module, 'send', fake_send)
    assert module.main() == 0
    assert captured['media'] == 'na_index-4x6_4x6in'
    assert captured['submit'] is True
    assert 'T4X6FULL' in capsys.readouterr().out


def test_every_media_type_defaults_to_ppd_resolution():
    """The native default must match what Epson's own CUPS path would render."""
    ppd = (ROOT / 'upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd').read_text(errors='replace')
    resolutions = dict(re.findall(r'^\*MediaType (\w+)/[^:]*: "<</HWResolution\[(\d+) ', ppd, re.MULTILINE))
    assert set(module.MEDIA_TYPES) <= set(resolutions)
    assert {resolutions[name] for name in module.MEDIA_TYPES} == {'360'}
    assert all(w % 2 == 0 and h % 2 == 0 for w, h, _ in module.PAGE_SIZES.values())
