import importlib.util
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "ttmp" / "2026" / "12" / "01" / "EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup" / "scripts" / "25-analyze-macos-cmy-path.py"
spec = importlib.util.spec_from_file_location("macos_cmy_analysis", SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(module)


def test_setter_evidence_extracts_private_setting_parameter_and_negation():
    disassembly = '''\
__ZN26CESCPageS04SetColorControl12SetRStrengthEv:
  2bd80:\t01 60 73 10\tadr\tx1, #945152 ; Objc cfstring ref: @"Cyan"
  2bd9c:\te8 03 08 4b\tneg\tw8, w8
  2bda8:\t21 02 80 52\tmov\tw1, #0x11
next_symbol:
'''
    assert module.setter_evidence(disassembly, "__ZN26CESCPageS04SetColorControl12SetRStrengthEv") == ("Cyan", 17, True)


def test_function_body_rejects_missing_symbol():
    try:
        module.function_body("other:\n", "missing")
    except ValueError as error:
        assert "setter symbol not found" in str(error)
    else:
        raise AssertionError("missing symbol was accepted")
