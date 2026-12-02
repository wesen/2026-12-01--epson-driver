import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/42-analyze-pic3-ink-mapping.py"
spec = importlib.util.spec_from_file_location("pic3_ink_mapping", SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(module)


def sample():
    return f'''{module.DATA_READER}:
  3bd0: 48 89 f3 movq %rsi, %rbx
  3df7: 48 8d 05 1a af 07 00 leaq 0x7af1a(%rip), %rax ## Objc cfstring ref: @"Ink"
  3e05: 48 8d b3 d0 02 00 00 leaq 0x2d0(%rbx), %rsi
  3e17: 8b 83 d0 02 00 00 movl 0x2d0(%rbx), %eax
  3e42: e8 00 00 00 00 callq __ZN10TDataArrayI7PICDataE7AddItemERKS0_
{module.CONVERTER}:
  30e9e: 4d 89 c6 movq %r8, %r14
  30ea1: 49 89 cd movq %rcx, %r13
  30ea4: 49 89 d7 movq %rdx, %r15
  30ea7: 89 f3 movl %esi, %ebx
  30ebc: 83 fb 03 cmpl $0x3, %ebx
  30eee: 41 c7 07 01 00 00 00 movl $0x1, (%r15)
  30ef9: 48 c7 00 5f 6b 6e 49 movq $0x496e6b5f, (%rax)
  30f00: ff cb decl %ebx
  30f02: 83 fb 04 cmpl $0x4, %ebx
  30f07: 48 8d 05 da 00 00 00 leaq 0xda(%rip), %rax
  30f0e: 48 63 0c 98 movslq (%rax,%rbx,4), %rcx
  30f12: 48 01 c1 addq %rax, %rcx
  30f15: ff e1 jmpq *%rcx
  30f23: 49 8b 06 movq (%r14), %rax
  30f26: 48 c7 00 03 00 00 00 movq $0x3, (%rax)
  30ff4: 3b ff ff ff .long 4294967099
'''


def test_resolves_signed_jump_table_and_pic_field():
    result = module.analyze(sample())
    assert result["jump_table_base"] == "0x30fe8"
    assert result["jump_target"] == "0x30f23"
    assert (result["pic_item"], result["pic_ink_value"], result["setting_identifier"], result["setting_value"]) == ("Ink", 4, "Ink_", 3)


@pytest.mark.parametrize("old,new", [
    ('ref: @"Ink"', 'ref: @"Media"'),
    ("leaq 0x2d0(%rbx)", "leaq 0x2d8(%rbx)"),
    (".long 4294967099", ".long 4294967098"),
    ("movq $0x3, (%rax)", "movq $0x2, (%rax)"),
])
def test_rejects_changed_evidence(old, new):
    with pytest.raises(ValueError):
        module.analyze(sample().replace(old, new))
