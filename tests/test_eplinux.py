from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image


SCRIPT = Path(__file__).parents[1] / "tools/eplinux.py"
SPEC = importlib.util.spec_from_file_location("eplinux", SCRIPT)
assert SPEC and SPEC.loader
eplinux = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(eplinux)


def render_args(**values):
    defaults = {"mode": "direct", "source_profile": None, "output_profile": None,
                "brightness": 0, "contrast": 0, "saturation": 0, "cyan": 0,
                "magenta": 0, "yellow": 0, "shadows": 0, "highlights": 0,
                "abwp_brightness": 0, "abwp_contrast": 0, "abwp_shadow": 0,
                "abwp_highlight": 0, "abwp_gamma": 220, "rendering_intent": 0, "blackpoint": True}
    return argparse.Namespace(**(defaults | values))


def test_modes_publish_recovered_limitations():
    assert eplinux.MODE_INFO["matching"]["portable_status"] == "available"
    assert eplinux.MODE_INFO["abwp"]["portable_status"] == "approximate"
    assert eplinux.MODE_INFO["vibrant"]["portable_status"] == "unavailable"
    assert "APF" in eplinux.MODE_INFO["film"]["reference"]


def test_grayscale_render_writes_neutral_rgb_image(tmp_path):
    source, output = tmp_path / "source.png", tmp_path / "output.png"
    Image.new("RGB", (1, 1), (200, 80, 20)).save(source)
    result = eplinux.render(source, output, render_args(mode="grayscale"))
    pixel = Image.open(output).getpixel((0, 0))
    assert pixel == (109, 109, 109)
    assert result["portable_status"] == "available"


def test_abwp_is_marked_as_an_approximation(tmp_path):
    source, output = tmp_path / "source.png", tmp_path / "output.png"
    Image.new("RGB", (1, 1), (80, 100, 180)).save(source)
    result = eplinux.render(source, output, render_args(mode="abwp", abwp_brightness=10))
    assert result["portable_status"] == "approximate"
    pixel = Image.open(output).getpixel((0, 0))
    assert pixel[0] == pixel[1] == pixel[2]
    assert "approximate" in result["implementation"]


def test_default_abwp_render_uses_observed_lookup(tmp_path):
    import hashlib
    import random
    values = random.Random(8675309).sample(range(1 << 24), 2048)
    image = Image.new("RGB", (len(values), 1))
    image.putdata([(value >> 16, (value >> 8) & 255, value & 255) for value in values])
    source, output = tmp_path / "source.png", tmp_path / "out.png"
    image.save(source)
    result = eplinux.render(source, output, render_args(mode="abwp"))
    with Image.open(output) as rendered:
        assert hashlib.sha256(rendered.tobytes()).hexdigest() == '20f76649c4919a063ea23b1010564183bcc22291b76329b160a5d702845a4e37'
    assert "observed default" in result["implementation"]


def test_vibrant_rejects_false_portable_claim(tmp_path):
    source = tmp_path / "source.png"
    Image.new("RGB", (1, 1)).save(source)
    with pytest.raises(ValueError, match="APF"):
        eplinux.render(source, tmp_path / "output.png", render_args(mode="vibrant"))


def test_plan_uses_ppd_to_validate_and_never_submits(tmp_path):
    image, ppd = tmp_path / "image.png", tmp_path / "epson.ppd"
    image.write_bytes(b"image")
    ppd.write_text("*OpenUI *EPIJ_CMat/Color: PickOne\n*EPIJ_CMat 3/Off: \"\"\n", encoding="latin-1")
    result = eplinux.plan("ET8550", image, ["EPIJ_CMat=3"], ppd)
    assert result["submission"] == "not submitted (dry run)"
    assert result["lp_args"] == ["lp", "-d", "ET8550", "-o", "EPIJ_CMat=3", str(image)]


def test_plan_requires_ppd_for_vendor_settings(tmp_path):
    image = tmp_path / "image.png"
    image.write_bytes(b"image")
    with pytest.raises(ValueError, match="requires --ppd"):
        eplinux.plan("ET8550", image, ["EPIJ_CMat=3"], None)


def test_linux_et8550_media_setting_generates_cups_plan(tmp_path):
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    image = tmp_path / "image.png"
    image.write_bytes(b"image")
    result = eplinux.plan("ET8550", image, ["MediaType=PMMATT_HIGH"], ppd)
    assert result["settings"] == {"MediaType": "PMMATT_HIGH"}
    assert "MediaType=PMMATT_HIGH" in result["lp_args"]


def test_linux_et8550_rejects_explicit_conflicting_media_and_source(tmp_path):
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    image = tmp_path / "image.png"
    image.write_bytes(b"image")
    with pytest.raises(ValueError, match="InputSlot=Cassette1 conflicts with MediaType=VELVET_FINE_HIGH"):
        eplinux.plan("ET8550", image, ["InputSlot=Cassette1", "MediaType=VELVET_FINE_HIGH"], ppd)


def test_linux_et8550_borderless_page_size_and_constraints(tmp_path):
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    image = tmp_path / "image.png"
    image.write_bytes(b"image")
    result = eplinux.plan("ET8550", image, ["PageSize=T4X6FULL"], ppd)
    assert result["settings"]["PageSize"] == "T4X6FULL"
    assert result["paper_geometry"]["paper_size"] == [288.0, 432.0]
    assert result["paper_geometry"]["imageable_bounds"] == [0.0, 0.0, 288.0, 432.0]
    normal = eplinux.plan("ET8550", image, ["PageSize=4X6FULL"], ppd)
    assert normal["paper_geometry"]["imageable_bounds"] == [8.4, 8.4, 279.6, 423.6]
    with pytest.raises(ValueError, match="PPD constraint"):
        eplinux.plan("ET8550", image, ["PageSize=T4X6FULL", "MediaType=LETTERHEAD_HIGH"], ppd)
    with pytest.raises(ValueError, match="not present in supplied PPD"):
        eplinux.plan("ET8550", image, ["Resolution=720x720dpi"], ppd)


def test_layout_fit_centers_photo_inside_ppd_imageable_bounds(tmp_path):
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    image = tmp_path / "photo.png"
    Image.new("RGB", (400, 600)).save(image)
    borderless = eplinux.layout_fit(image, ppd, "T4X6FULL")
    assert borderless["placement_points"] == pytest.approx([0, 0, 288, 432])
    normal = eplinux.layout_fit(image, ppd, "4X6FULL")
    x, y, w, h = normal["placement_points"]
    assert x == pytest.approx(8.4)
    assert y >= 8.4
    assert x + w == pytest.approx(279.6)
    assert h == pytest.approx(w * 1.5)


def test_render_page_places_image_and_preserves_profile(tmp_path):
    from PIL import ImageCms
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    source, output = tmp_path / "photo.png", tmp_path / "page.png"
    Image.new("RGB", (40, 60), "red").save(source, icc_profile=profile)
    result = eplinux.render_page(source, output, ppd, "4X6FULL", 72)
    with Image.open(output) as page:
        assert page.size == (288, 432)
        assert page.getpixel((0, 0)) == (255, 255, 255)
        assert page.getpixel((144, 216)) == (255, 0, 0)
        assert page.info["icc_profile"] == profile
    assert result["image_origin_pixels"][0] == 8


def test_fill_crops_photo_to_imageable_area_without_painting_margins(tmp_path):
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    source, output = tmp_path / "wide.png", tmp_path / "page.png"
    Image.new("RGB", (200, 100), "red").save(source)
    result = eplinux.render_page(source, output, ppd, "4X6FULL", 72, "fill")
    with Image.open(output) as page:
        assert page.getpixel((0, 216)) == (255, 255, 255)
        assert page.getpixel((9, 216)) == (255, 0, 0)
        assert page.getpixel((278, 216)) == (255, 0, 0)
    assert result["sizing"] == "fill"


def test_matching_uses_embedded_profile_and_explicit_override(tmp_path):
    from PIL import ImageCms
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    source, output, icc = tmp_path / "source.png", tmp_path / "out.png", tmp_path / "srgb.icc"
    icc.write_bytes(profile)
    Image.new("RGB", (2, 1), (120, 60, 30)).save(source, icc_profile=profile)
    result = eplinux.render(source, output, render_args(mode="matching", output_profile=icc))
    assert result["matching_source_profile"] == "embedded ICC"
    assert Image.open(output).info["icc_profile"] == profile
    result = eplinux.render(source, output, render_args(mode="matching", source_profile=icc, output_profile=icc, blackpoint=False))
    assert result["matching_source_profile"] == str(icc)


def test_direct_preserves_embedded_profile(tmp_path):
    from PIL import ImageCms
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    source, output = tmp_path / "source.png", tmp_path / "out.png"
    Image.new("RGB", (1, 1), (120, 60, 30)).save(source, icc_profile=profile)
    eplinux.render(source, output, render_args())
    assert Image.open(output).info["icc_profile"] == profile


def test_transparency_composites_on_white_for_render_and_page(tmp_path):
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    source, output, page = tmp_path / "alpha.png", tmp_path / "out.png", tmp_path / "page.png"
    Image.new("RGBA", (4, 6), (0, 0, 0, 0)).save(source)
    eplinux.render(source, output, render_args())
    assert Image.open(output).getpixel((0, 0)) == (255, 255, 255)
    eplinux.render_page(source, page, ppd, "T4X6FULL", 72)
    assert Image.open(page).getpixel((144, 216)) == (255, 255, 255)


def test_tagged_cmyk_is_not_relabelled_as_rgb(tmp_path):
    source = tmp_path / "cmyk.tif"
    Image.new("CMYK", (1, 1)).save(source, icc_profile=b"profile")
    with pytest.raises(ValueError, match="tagged CMYK"):
        eplinux.render(source, tmp_path / "out.png", render_args())


def test_failed_cups_submission_is_reported_and_cli_exits_nonzero(tmp_path, monkeypatch, capsys):
    image = tmp_path / "photo.png"
    image.write_bytes(b"image")
    monkeypatch.setattr(eplinux.subprocess, "run", lambda *a, **kw: SimpleNamespace(
        returncode=1, stdout="", stderr="unknown destination"))
    monkeypatch.setattr(eplinux.sys, "argv", ["eplinux", "submit", "--input", str(image), "--confirm-submit"])
    assert eplinux.main() == 1
    result = json.loads(capsys.readouterr().out)
    assert result["submission"] == "failed"
    assert result["stderr"] == "unknown destination"


def test_successful_cups_submission_is_reported(monkeypatch):
    monkeypatch.setattr(eplinux.subprocess, "run", lambda *a, **kw: SimpleNamespace(
        returncode=0, stdout="request id is queue-1", stderr=""))
    assert eplinux.submit({"lp_args": ["lp"]}, True)["submission"] == "submitted"


def test_driver_adjustment_is_validated_and_added_to_linux_plan(tmp_path, monkeypatch, capsys):
    ppd = Path(__file__).parents[1] / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    image = tmp_path / "photo.png"
    image.write_bytes(b"image")
    monkeypatch.setattr(eplinux.sys, "argv", ["eplinux", "plan", "--input", str(image), "--ppd", str(ppd), "--driver-brightness", "10"])
    assert eplinux.main() == 0
    result = json.loads(capsys.readouterr().out)
    assert result["settings"]["Brightness"] == "10"
    assert "Brightness=10" in result["lp_args"]
    assert "offline captures" in result["driver_adjustment_evidence"]


def test_inspect_stream_reports_signed_quality_and_missing_page_record(tmp_path):
    stream = tmp_path / "job.escpr"
    stream.write_bytes(b"\x1bq\x09\x00\x00\x00setq" + bytes([5, 2, 0, 231, 0, 25, 3, 0, 0]))
    result = eplinux.inspect_stream(stream)
    assert result["q_setq"]["brightness"] == -25
    assert result["q_setq"]["saturation"] == 25
    assert result["p_setq"] == []
    assert result["q_setb"] == []


def test_patch_quality_cli_changes_only_requested_wire_field(tmp_path, monkeypatch, capsys):
    source, output = tmp_path / "input.escpr", tmp_path / "output.escpr"
    data = b"\x1bq\x09\x00\x00\x00setq" + bytes([5, 2, 0, 0, 0, 0, 3, 0, 0]) + b"tail"
    source.write_bytes(data)
    monkeypatch.setattr(eplinux.sys, "argv", ["eplinux", "patch-quality", "--input", str(source), "--output", str(output), "--driver-contrast", "25"])
    assert eplinux.main() == 0
    result = json.loads(capsys.readouterr().out)
    assert result["q_setq"]["contrast"] == 25
    assert [i for i, (a, b) in enumerate(zip(data, output.read_bytes())) if a != b] == [14]
