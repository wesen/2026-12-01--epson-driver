import importlib.util
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("epsonctl", ROOT / "tools" / "epsonctl.py")
epsonctl = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(epsonctl)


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
