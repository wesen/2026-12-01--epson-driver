import importlib.util
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("escpr_image", ROOT / "tools" / "escpr_image.py")
module = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(module)


def test_filter_input_centers_image_and_writes_observed_marker(tmp_path):
    source = tmp_path / "source.png"
    destination = tmp_path / "filter.rgb"
    Image.new("RGB", (2, 1), (255, 0, 0)).save(source)
    result = module.render_filter_input(source, destination, 4, 4)
    assert result["bytes"] == 2 + 4 * 4 * 3
    data = destination.read_bytes()
    assert data[:2] == b"\x01\x00"
    pixels = Image.frombytes("RGB", (4, 4), data[2:])
    assert pixels.getpixel((1, 1)) == (255, 0, 0)
    assert pixels.getpixel((3, 1)) == (255, 0, 0)
    assert pixels.getpixel((0, 0)) == (255, 255, 255)
