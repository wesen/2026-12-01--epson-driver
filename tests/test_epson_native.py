import importlib.util
import sys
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
