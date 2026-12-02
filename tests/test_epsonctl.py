import importlib.util
import gzip
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("epsonctl", ROOT / "tools" / "epsonctl.py")
epsonctl = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(epsonctl)

inspect_spec = importlib.util.spec_from_file_location(
    "inspect_apple_raster", ROOT / "ttmp" / "2026" / "12" / "01" /
    "EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup" /
    "scripts" / "21-inspect-apple-raster.py"
)
apple_raster = importlib.util.module_from_spec(inspect_spec)
assert inspect_spec.loader is not None
inspect_spec.loader.exec_module(apple_raster)


def test_parse_ppd_keeps_vendor_option_values_and_ignores_localizations(tmp_path):
    ppd = tmp_path / "sample.ppd"
    ppd.write_text(
        "*OpenUI *EPIJ_CMat/Color Settings: PickOne\n"
        "*DefaultEPIJ_CMat: 0\n"
        "*EPIJ_CMat 0/Manual Settings: \"\"\n"
        "*EPIJ_CMat 3/Off (No Color Adjustment): \"\"\n"
        "*fr.EPIJ_CMat 0/Manuel: \"\"\n"
        "*CloseUI: *EPIJ_CMat\n",
        encoding="latin-1",
    )
    parsed = epsonctl.parse_ppd(ppd)
    option = parsed["options"]["EPIJ_CMat"]
    assert option["default"] == "0"
    assert option["choices"] == [
        {"value": "0", "label": "Manual Settings"},
        {"value": "3", "label": "Off (No Color Adjustment)"},
    ]


def test_parse_ppd_accepts_the_compressed_vendor_ppd_form(tmp_path):
    ppd = tmp_path / "sample.ppd.gz"
    ppd.write_bytes(gzip.compress(
        b'*OpenUI *EPIJ_CCor/Color Mode: PickOne\n'
        b'*DefaultEPIJ_CCor: 6\n'
        b'*EPIJ_CCor 6/Adobe RGB: ""\n'
    ))
    parsed = epsonctl.parse_ppd(ppd)
    assert parsed["options"]["EPIJ_CCor"] == {
        "label": "Color Mode", "kind": "PickOne", "default": "6",
        "choices": [{"value": "6", "label": "Adobe RGB"}],
    }


def test_parse_linux_et8550_ppd_recovers_media_quality_choices():
    ppd = ROOT / "upstream/epson-inkjet-printer-escpr2/ppd/Epson-ET-8550_Series-epson-escpr2-en.ppd"
    parsed = epsonctl.parse_ppd(ppd)
    choices = parsed["options"]["MediaType"]["choices"]
    assert any(choice["value"] == "PMMATT_HIGH" for choice in choices)


def test_ticket_schema_reports_public_option_mapping_and_unmapped_controls(tmp_path):
    import plistlib
    schema = tmp_path / "PrintingDataToDisplayInfo.plist"
    schema.write_bytes(plistlib.dumps({"IDInfo": {
        "EPIJ_Cyan": {"ItemID": 12, "ByteLength": 1, "OptionID": {"EPIJ_Cyan": {"0_Base": -25}}},
        "@ColorControl": {"ItemID": 7, "ByteLength": 1, "OptionID": {"EPIJ_CMat": {"0": 2, "3": 4}}},
    }}))
    options = {
        "EPIJ_Cyan": {"default": "0", "choices": [{"value": "0", "label": "0"}]},
        "EPIJ_CMat": {"default": "0", "choices": [{"value": "0", "label": "Manual"}]},
        "EPIJ_Unmapped": {"default": "1", "choices": []},
    }
    result = epsonctl.ticket_schema(schema, options)
    cyan = next(item for item in result["controls"] if item["ticket_field"] == "EPIJ_Cyan")
    assert cyan["item_id"] == 12
    assert cyan["sources"][0]["ticket_value_map"] == {"0_Base": -25}
    color = next(item for item in result["controls"] if item["ticket_field"] == "@ColorControl")
    assert color["sources"][0]["ppd_option"] == "EPIJ_CMat"
    assert result["ppd_options_without_ticket_mapping"] == ["EPIJ_Unmapped"]


def test_print_layout_cache_reports_app_values_without_inferring_driver_conversion(tmp_path):
    cache = tmp_path / "print-layout.json"
    cache.write_text(
        """{
          "CacheVersion": "1", "DriverVersion": "13.51",
          "DefaultSettings": {"Media": "12", "Quality": "2", "Ink": "1"},
          "MediaInfo": {"12": {"ICCProfilePathInfo": [{"-1": {"-1": {
            "ICCProfileDescription": "Matte", "ICCProfilePath": "/tmp/matte.icc"
          }}}]}},
          "RelationDatabase": [{"MediaID": "12", "SupportPaperSizes": [{"SupportPaperSources": [{
            "SupportColors": [{"ColorID": "1", "SupportQualities": [{"QualityID": "2"}, {"QualityID": "0"}]}]
          }]}]}]
        }""",
        encoding="utf-8",
    )
    result = epsonctl.print_layout_cache(cache)
    assert result["defaults"] == {"Media": "12", "Quality": "2", "Ink": "1"}
    assert result["media_profiles"] == [{"media_id": "12", "description": "Matte", "path": "/tmp/matte.icc"}]
    assert result["supported_quality_by_media_color"] == [
        {"media_id": "12", "color_id": "1", "quality_ids": ["0", "2"]}
    ]
    assert "does not infer" in result["note"]


def test_print_plan_validates_epson_option_and_does_not_submit(tmp_path):
    image = tmp_path / "image.png"
    image.write_bytes(b"not decoded during planning")
    options = {"EPIJ_CMat": {"choices": [{"value": "0", "label": "Manual"}, {"value": "3", "label": "Off"}]}}
    plan = epsonctl.print_plan("ET8550_Test", image, ["EPIJ_CMat=3"], options)
    assert plan["submission"] == "not submitted (dry run)"
    assert plan["lp_args"] == ["lp", "-d", "ET8550_Test", "-o", "EPIJ_CMat=3", str(image)]


def test_print_plan_rejects_unknown_option(tmp_path):
    image = tmp_path / "image.png"
    image.write_bytes(b"x")
    try:
        epsonctl.print_plan("queue", image, ["NotEpson=1"], {})
    except ValueError as exc:
        assert str(exc) == "unknown Epson option: NotEpson"
    else:
        raise AssertionError("unknown setting accepted")


def test_photo_preset_has_verified_ticket_geometry(tmp_path):
    image = tmp_path / "image.png"
    image.write_bytes(b"x")
    options = {
        "EPIJ_Medi": {"choices": [{"value": "12", "label": "Matte"}]},
        "EPIJ_FdSo": {"choices": [{"value": "0", "label": "Rear"}]},
        "EPIJ_Qual": {"choices": [{"value": "306", "label": "High"}]},
        "EPIJ_CMat": {"choices": [{"value": "0", "label": "Manual"}]},
        "EPIJ_CCor": {"choices": [{"value": "6", "label": "Adobe RGB"}]},
        "EPIJ_OSColMat": {"choices": [{"value": "1", "label": "Vendor"}]},
        "EPIJ_PSrc": {"choices": [{"value": "2", "label": "Standard"}]},
        "EPIJ_Size": {"choices": [{"value": "4", "label": "Letter"}]},
    }
    plan = epsonctl.print_plan("queue", image, [], options, "photo-matte-adobe-rgb")
    assert plan["settings"]["Resolution"] == "720x720dpi"
    assert plan["settings"]["PageSize"] == "Letter"


def test_inspect_apple_raster_reads_observed_geometry(tmp_path):
    capture = tmp_path / "capture.urf"
    capture.write_bytes(b"UNIRAST\0" + b"\0" * 16 + (6120).to_bytes(4, "big") + (7920).to_bytes(4, "big"))
    result = apple_raster.inspect(capture)
    assert result["observed_width_pixels"] == 6120
    assert result["observed_height_pixels"] == 7920


def test_render_image_applies_cyan_as_red_reduction(tmp_path):
    from PIL import Image
    source = tmp_path / "source.png"
    output = tmp_path / "output.png"
    Image.new("RGB", (1, 1), (200, 100, 50)).save(source)
    result = epsonctl.render_image(source, output, cyan=25)
    assert result["adjustments"]["cyan"] == 25
    assert Image.open(output).getpixel((0, 0)) == (136, 100, 50)
    assert result["source_profile"] == "sRGB"


def test_render_image_applies_shadow_and_highlight_tone_curve(tmp_path):
    from PIL import Image
    source = tmp_path / "source.png"
    output = tmp_path / "output.png"
    Image.new("RGB", (2, 1)).save(source)
    image = Image.open(source).convert("RGB")
    image.putdata([(32, 32, 32), (224, 224, 224)])
    image.save(source)
    result = epsonctl.render_image(source, output, shadows=25, highlights=-25)
    shadow, highlight = list(Image.open(output).getdata())
    assert shadow[0] > 32
    assert highlight[0] < 224
    assert result["adjustments"]["shadows"] == 25
    assert result["adjustments"]["highlights"] == -25


def test_render_image_rejects_missing_printer_profile(tmp_path):
    from PIL import Image
    source = tmp_path / "source.png"
    Image.new("RGB", (1, 1)).save(source)
    try:
        epsonctl.render_image(source, tmp_path / "out.png", printer_profile=tmp_path / "missing.icc")
    except ValueError as exc:
        assert "printer profile not found" in str(exc)
    else:
        raise AssertionError("missing profile accepted")


def test_submit_plan_requires_confirmation_and_runs_validated_args(monkeypatch):
    plan = {"lp_args": ["lp", "-d", "queue", "image.png"], "submission": "not submitted (dry run)"}
    try:
        epsonctl.submit_plan(plan, False)
    except ValueError as exc:
        assert str(exc) == "submit requires --confirm-submit"
    else:
        raise AssertionError("submission ran without confirmation")
    calls = []
    monkeypatch.setattr(epsonctl.subprocess, "run", lambda args, **kwargs: calls.append((args, kwargs)) or SimpleNamespace(returncode=0, stdout="queued\n", stderr=""))
    result = epsonctl.submit_plan(plan, True)
    assert calls[0][0] == plan["lp_args"]
    assert result["submission"] == "submitted"


def test_submit_plan_can_report_exact_completed_job(monkeypatch):
    responses = iter([
        SimpleNamespace(returncode=0, stdout="request id is queue-42 (1 file(s))\n", stderr=""),
        SimpleNamespace(returncode=0, stdout="", stderr=""),
        SimpleNamespace(returncode=0, stdout="queue-42 user 1 done\n", stderr=""),
    ])
    monkeypatch.setattr(epsonctl.subprocess, "run", lambda *args, **kwargs: next(responses))
    result = epsonctl.submit_plan({"lp_args": ["lp", "-d", "queue", "image.png"]}, True, wait_seconds=1)
    assert result["completion"] == {"job_id": "queue-42", "status": "completed"}


def test_job_poll_lists_jobs_then_matches_the_exact_id(monkeypatch):
    calls = []
    responses = iter([
        SimpleNamespace(returncode=0, stdout="queue-42 user 1 active\n", stderr=""),
        SimpleNamespace(returncode=0, stdout="", stderr=""),
        SimpleNamespace(returncode=0, stdout="queue-42 user 1 done\n", stderr=""),
    ])

    def fake_run(args, **kwargs):
        calls.append(args)
        return next(responses)

    monkeypatch.setattr(epsonctl.subprocess, "run", fake_run)
    ticks = iter([0.0, 0.0])
    monkeypatch.setattr(epsonctl.time, "monotonic", lambda: next(ticks))
    monkeypatch.setattr(epsonctl.time, "sleep", lambda _seconds: None)

    assert epsonctl.wait_for_job("queue-42", 1) == {"job_id": "queue-42", "status": "completed"}
    assert calls == [
        ["lpstat", "-W", "not-completed", "-o"],
        ["lpstat", "-W", "not-completed", "-o"],
        ["lpstat", "-W", "completed", "-o"],
    ]


def test_job_poll_reports_errors_without_claiming_a_missing_job(monkeypatch):
    monkeypatch.setattr(
        epsonctl.subprocess,
        "run",
        lambda *_args, **_kwargs: SimpleNamespace(returncode=1, stdout="", stderr="Bad file descriptor"),
    )

    assert epsonctl.wait_for_job("queue-42", 1) == {"job_id": "queue-42", "status": "poll-error"}


def test_job_poll_does_not_confuse_a_job_id_prefix(monkeypatch):
    responses = iter([
        SimpleNamespace(returncode=0, stdout="queue-420 user 1 active\n", stderr=""),
        SimpleNamespace(returncode=0, stdout="queue-420 user 1 done\n", stderr=""),
    ])
    monkeypatch.setattr(epsonctl.subprocess, "run", lambda *args, **kwargs: next(responses))
    assert epsonctl.wait_for_job("queue-42", 1) == {"job_id": "queue-42", "status": "no-longer-active"}
