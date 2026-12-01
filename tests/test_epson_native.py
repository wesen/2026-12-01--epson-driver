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
