import importlib.util
import sys
from pathlib import Path
from PIL import Image, ImageCms
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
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


def test_native_input_composites_transparency_on_white(tmp_path):
    source, destination = tmp_path / "alpha.png", tmp_path / "filter.rgb"
    Image.new("RGBA", (1, 1), (0, 0, 0, 0)).save(source)
    module.render_filter_input(source, destination, 2, 2)
    assert destination.read_bytes()[2:] == b"\xff" * 12


def test_mono_filter_input_is_one_grayscale_byte_per_pixel(tmp_path):
    source, destination = tmp_path / 'color.png', tmp_path / 'mono.raw'
    image = Image.new('RGB', (3, 1))
    image.putdata([(255, 0, 0), (0, 255, 0), (0, 0, 255)])
    image.save(source)
    result = module.render_filter_input(source, destination, 3, 1, ink_mode='mono')
    assert destination.read_bytes() == b'\x01\x00' + bytes((76, 150, 28))
    assert result['format'] == 'epson-linux-filter-gray-v1'
    assert result['bytes'] == 5


def test_inset_preserves_image_and_creates_white_border(tmp_path):
    source, destination = tmp_path / "red.png", tmp_path / "filter.rgb"
    Image.new("RGB", (2, 2), (255, 0, 0)).save(source)
    result = module.render_filter_input(source, destination, 10, 10, inset_mm=2 * 25.4 / 360)
    pixels = Image.frombytes("RGB", (10, 10), destination.read_bytes()[2:])
    assert result["inset_pixels"] == 2
    assert pixels.getbbox() == (0, 0, 10, 10)
    assert pixels.getpixel((1, 5)) == (255, 255, 255)
    assert pixels.getpixel((2, 5)) == (255, 0, 0)
    assert pixels.getpixel((7, 5)) == (255, 0, 0)
    assert pixels.getpixel((8, 5)) == (255, 255, 255)


def test_fill_crops_center_and_keeps_inset(tmp_path):
    source, output = tmp_path / 'stripes.png', tmp_path / 'filter.rgb'
    image = Image.new('RGB', (6, 2))
    for x in range(6):
        for y in range(2):
            image.putpixel((x, y), (x * 40, 0, 0))
    image.save(source)
    module.render_filter_input(source, output, 4, 4, inset_mm=25.4 / 360, sizing='fill')
    canvas = Image.frombytes('RGB', (4, 4), output.read_bytes()[2:])
    assert canvas.getpixel((0, 1)) == (255, 255, 255)
    assert canvas.getpixel((1, 1)) == (80, 0, 0)
    assert canvas.getpixel((2, 1)) == (120, 0, 0)


def test_rotation_is_clockwise_and_preview_matches_raster(tmp_path):
    source, output, preview = tmp_path / 'source.png', tmp_path / 'out.rgb', tmp_path / 'preview.png'
    image = Image.new('RGB', (2, 1))
    image.putdata([(255, 0, 0), (0, 0, 255)])
    image.save(source)
    result = module.render_filter_input(source, output, 1, 2, rotation=90, preview=preview)
    with Image.open(preview) as canvas:
        assert list(canvas.getdata()) == [(255, 0, 0), (0, 0, 255)]
        assert canvas.tobytes() == output.read_bytes()[2:]
    assert result['preview'] == str(preview)


@pytest.mark.parametrize("inset", [-1, float('nan'), float('inf'), 1])
def test_invalid_inset_rejected(tmp_path, inset):
    with pytest.raises(ValueError, match="inset"):
        module.render_filter_input(tmp_path / "unused", tmp_path / "out", 10, 10, inset_mm=inset)


def test_native_input_converts_embedded_rgb_profile_to_srgb(tmp_path):
    source, destination = tmp_path / "tagged.png", tmp_path / "filter.rgb"
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    Image.new("RGB", (1, 1), (120, 60, 30)).save(source, icc_profile=profile)
    result = module.render_filter_input(source, destination, 1, 1)
    assert result["color_space"] == "sRGB (embedded ICC converted)"
    assert destination.read_bytes()[2:] == bytes([120, 60, 30])


def test_native_input_rejects_tagged_cmyk(tmp_path):
    source = tmp_path / "cmyk.tif"
    Image.new("CMYK", (1, 1)).save(source, icc_profile=b"profile")
    with pytest.raises(ValueError, match="tagged CMYK"):
        module.render_filter_input(source, tmp_path / "filter.rgb", 1, 1)


def test_native_input_converts_adobe_rgb_when_reference_profile_available(tmp_path):
    profile_path = Path("/System/Library/ColorSync/Profiles/AdobeRGB1998.icc")
    if not profile_path.is_file():
        pytest.skip("Adobe RGB reference profile is not installed")
    source, destination = tmp_path / "adobe.png", tmp_path / "filter.rgb"
    Image.new("RGB", (1, 1), (160, 80, 40)).save(source, icc_profile=profile_path.read_bytes())
    module.render_filter_input(source, destination, 1, 1)
    assert destination.read_bytes()[2:] == bytes([182, 79, 32])


def test_inset_uses_selected_resolution(tmp_path):
    source, output = tmp_path / 'red.png', tmp_path / 'filter.rgb'
    Image.new('RGB', (2, 2), (255, 0, 0)).save(source)
    result = module.render_filter_input(source, output, 20, 20, inset_mm=2 * 25.4 / 720, dpi=720)
    assert (result['dpi'], result['inset_pixels']) == (720, 2)
