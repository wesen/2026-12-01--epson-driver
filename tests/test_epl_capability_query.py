"""Unit tests for the guarded non-printing Print Layout query helper."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/31-query-epl-settings.py"
SPEC = importlib.util.spec_from_file_location("epl_capability_query", SCRIPT)
assert SPEC and SPEC.loader
query = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(query)


def test_request_uses_currentset_and_static_nonprinting_command(tmp_path: Path):
    current = {"JKEY_PRINTER_QUEUE_NAME": "EPSON_ET_8550_Series", "JKEY_PRINTER_MEDIA_ID": 12}
    request = query.build_request({"JKEY_PRINTER_CURRENTSET": current}, tmp_path / "pic", tmp_path / "out.json", 360)
    assert request["JKEY_PRINTER_CURRENTSET"] == current
    assert request["JKEY_PRINTER_CHANGED_PARAM"] == 0
    assert request["JKEY_PRINTER_TARGETRESOLUTION"] == 360
    line = query.command_line("settings", request).decode()
    assert line.startswith("CreatePrintSettingList,")
    assert "PrintPage" not in line
    assert line.endswith(",x\n")


def test_media_request_uses_cache_queue_and_whitelisted_command(tmp_path: Path):
    current = {"JKEY_PRINTER_QUEUE_NAME": "EPSON_ET_8550_Series"}
    request = query.build_media_request({"JKEY_PRINTER_CURRENTSET": current}, tmp_path / "pic", tmp_path / "out.json", 12)
    assert request["JKEY_PRINTER_QUEUE_NAME"] == "EPSON_ET_8550_Series"
    assert request["JKEY_PRINTER_MEDIA_ID"] == 12
    assert query.command_line("media", request).decode().startswith("GetMediaParam,")
    assert "PrintPage" not in " ".join(query.COMMANDS.values())


def test_result_decoder_handles_url_encoded_native_reply():
    assert query.decode_result(b"%7B%22RESULT_KEY%22%3A0%7D\n") == {"RESULT_KEY": 0}


def test_query_requires_currentset_and_positive_resolution(tmp_path: Path):
    with pytest.raises(ValueError, match="CURRENTSET"):
        query.build_request({}, tmp_path, tmp_path / "out.json", 360)
    with pytest.raises(ValueError, match="positive"):
        query.build_request({"JKEY_PRINTER_CURRENTSET": {}}, tmp_path, tmp_path / "out.json", 0)


def test_query_accepts_frontend_media_and_color_change_codes(tmp_path: Path):
    info = {"JKEY_PRINTER_CURRENTSET": {"JKEY_PRINTER_MEDIA_ID": 12, "JKEY_PAGE_COLOR_TYPE": 2}}
    assert query.build_request(info, tmp_path, tmp_path / "out.json", 360, 2)["JKEY_PRINTER_CHANGED_PARAM"] == 2
    result = query.build_request(info, tmp_path, tmp_path / "out.json", 360, 6)
    assert result["JKEY_PRINTER_CHANGED_PARAM"] == 6
    assert result["JKEY_PRINTER_CURRENTSET"]["JKEY_PAGE_COLOR_TYPE"] == 2
    with pytest.raises(ValueError, match="changed_param"):
        query.build_request(info, tmp_path, tmp_path / "out.json", 360, 7)


def test_load_pic_info_requires_currentset(tmp_path: Path):
    (tmp_path / "picInfo.json").write_text(json.dumps({"other": 1}))
    with pytest.raises(ValueError, match="CURRENTSET"):
        query.load_pic_info(tmp_path)
