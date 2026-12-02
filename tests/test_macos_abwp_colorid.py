import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).parents[1] / 'ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/39-analyze-abwp-colorid.py'
spec = importlib.util.spec_from_file_location('abwp_colorid', SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(module)


def test_missing_color_mode_function_is_rejected():
    with pytest.raises(ValueError, match='missing function'):
        module.analyze('', {'GestaltInfo': {}})


def test_conversion_evidence_reports_machine_flag_and_settings():
    symbols = ('HalftoneIntent', 'HalftoneGamma', 'Brightness', 'Contrast',
               'ColorID', 'ABWPGamma', 'ABWPBrightness', 'ABWPContrast')
    dis = '__ZN14CERCMColorMode18OnConvertColorModeEP20CERCMFilterParameter:\n'
    dis += '\n'.join(f'  adr x1, #1 ; Objc cfstring ref: @"{name}"' for name in symbols)
    dis += '\n  ccmp\tx8, #0x7\n  mov\tw2, #0x3\n  bl __ZN14CERCMColorMode36IsCopyMonochromeAdjustmentToABWPModeEv\n'
    dis += '__ZN14CERCMColorMode36IsCopyMonochromeAdjustmentToABWPModeEv:\n'
    dis += '  adr x1, #1 ; Objc cfstring ref: @"CopyMonochromeAdjustmentToABWP"\n  cmp\tw20, #0x1\n'
    result = module.analyze(dis, {'GestaltInfo': {'CopyMonochromeAdjustmentToABWP': 1}})
    assert result['machine_flag_value'] == 1
    assert result['halftone_intent_required'] == 7
    assert result['color_id_set'] == 3
