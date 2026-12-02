import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/43-analyze-opener-ink-key.py"
spec = importlib.util.spec_from_file_location("opener_ink_key", SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(module)


def fixture():
    return f'''{module.SET_DATA}:
 movq %rdx, %r15
 movq %rsi, %rbx
 movq %rbx, %rdi
 callq {module.KEY_CONVERTER}
 movq %r15, %rsi
 callq {module.VALUE_CONVERTER}
 callq SendMessageToEPIJDataManager
{module.KEY_CONVERTER}:
 callq {module.CHAR_CONVERTER}
 leaq Objc cfstring ref: @"EPIJ_"
 callq CCFMutableString6Create
 callq CCFMutableString6AppendEPKc
{module.CHAR_CONVERTER}:
 movabsq $-0x100000000000000, %r8
 movl $0x38, %ecx
 andq %rdi, %rax
 shrq %cl, %rax
 movb %al, (%rsi)
 shrq $0x8, %r8
{module.VALUE_CONVERTER}:
 leaq Objc cfstring ref: @"%qi"
'''


def test_numeric_ink_identifier_converts_to_vendor_key():
    result = module.analyze(fixture())
    assert (result["setting_id_text"], result["vendor_key"], result["formatted_value"]) == ("Ink_", "EPIJ_Ink_", "3")


@pytest.mark.parametrize("old,new", [
    ('@"EPIJ_"', '@"EPSON_"'),
    ('@"%qi"', '@"%qu"'),
    ("shrq $0x8, %r8", "shlq $0x8, %r8"),
    ("movq %r15, %rsi", "movq %r14, %rsi"),
])
def test_rejects_changed_key_conversion(old, new):
    with pytest.raises(ValueError):
        module.analyze(fixture().replace(old, new))
