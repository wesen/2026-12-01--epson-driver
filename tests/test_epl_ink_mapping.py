import importlib.util
from pathlib import Path
import pytest


SCRIPT = Path(__file__).parents[1] / 'ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/41-analyze-epl-ink-mapping.py'
spec = importlib.util.spec_from_file_location('ink_mapping', SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(module)


def test_rejects_disassembly_without_expected_function():
    with pytest.raises(ValueError, match='symbol not found'):
        module.analyze('')
