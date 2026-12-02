#!/usr/bin/env python3
"""Inspect a macOS Epson conversion path that can set ColorID to 3."""
import json
import plistlib
import re
import subprocess
import tempfile
from pathlib import Path

LIBRARY = Path('/Library/Printers/EPSON/InkjetPrinter2/Libraries/EPConvertManager.framework/Versions/A/EPConvertManager')
INFO = Path('/Library/Printers/EPSON/InkjetPrinter2/Machine/EP20C0605A.data/Contents/Resources/PrinterInfo.xml')
OBJDUMP = '/opt/homebrew/opt/llvm/bin/llvm-objdump'


def function_body(disassembly: str, symbol: str) -> str:
    match = re.search(r'^' + re.escape(symbol) + r':\n(.*?)(?=^__\S+:\n|\Z)', disassembly, re.M | re.S)
    if not match:
        raise ValueError(f'missing function {symbol}')
    return match.group(1)


def analyze(disassembly: str, info: dict) -> dict:
    body = function_body(disassembly, '__ZN14CERCMColorMode18OnConvertColorModeEP20CERCMFilterParameter')
    guard = function_body(disassembly, '__ZN14CERCMColorMode36IsCopyMonochromeAdjustmentToABWPModeEv')
    required = ('@"HalftoneIntent"', 'ccmp\tx8, #0x7',
                '__ZN14CERCMColorMode36IsCopyMonochromeAdjustmentToABWPModeEv',
                '@"HalftoneGamma"', '@"Brightness"', '@"Contrast"', '@"ColorID"',
                'mov\tw2, #0x3', '@"ABWPGamma"', '@"ABWPBrightness"', '@"ABWPContrast"')
    if any(part not in body for part in required):
        raise ValueError('missing expected ColorID conversion evidence')
    if '@"CopyMonochromeAdjustmentToABWP"' not in guard or 'cmp\tw20, #0x1' not in guard:
        raise ValueError('missing expected machine flag evidence')
    gestalt = info.get('GestaltInfo', {})
    return {'halftone_intent_required': 7, 'machine_flag': 'CopyMonochromeAdjustmentToABWP',
            'machine_flag_value': gestalt.get('CopyMonochromeAdjustmentToABWP'),
            'color_id_set': 3, 'copied_settings': ['HalftoneGamma → ABWPGamma',
                                                    'Brightness → ABWPBrightness', 'Contrast → ABWPContrast'],
            'limitation': 'static conversion path; runtime settings and other possible ColorID writers are not verified'}


def main() -> None:
    with tempfile.TemporaryDirectory(prefix='epson-abwp-colorid-') as tmp:
        thin = Path(tmp) / 'EPConvertManager'
        subprocess.run(['lipo', str(LIBRARY), '-thin', 'arm64', '-output', str(thin)], check=True)
        dis = subprocess.check_output([OBJDUMP, '--macho', '--arch=arm64', '--disassemble', str(thin)], text=True)
        info = plistlib.loads(INFO.read_bytes())
        print(json.dumps(analyze(dis, info), indent=2))


if __name__ == '__main__':
    main()
