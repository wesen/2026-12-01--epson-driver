import importlib.util
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "ttmp" / "2026" / "12" / "01" / "EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup" / "scripts" / "26-analyze-et8550-command-path.py"
spec = importlib.util.spec_from_file_location("macos_command_path", SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(module)


def test_reads_the_et8550_machine_bundle_from_the_ppd():
    ppd = b'*PPD-Adobe: "4.3"\n*EPIJMachineBundleName: "EP20C0605W.data"\n'
    assert module.machine_bundle_from_ppd(ppd) == "EP20C0605W.data"


def test_selects_the_consumer_escpr_lv5_path_for_command_type_three():
    info = {"CommandInfo": {"CommandType": 3}}
    assert module.command_type_from_machine_info(info) == 3
    assert module.MANAGER_BY_COMMAND_TYPE[3] == "CConsumerESCPRLv5CommandManager"
    assert module.MANAGER_BY_COMMAND_TYPE[8] == "CESCPageS04CommandManager"


def test_rejects_missing_machine_selector():
    with pytest.raises(ValueError, match="CommandInfo.CommandType"):
        module.command_type_from_machine_info({})
