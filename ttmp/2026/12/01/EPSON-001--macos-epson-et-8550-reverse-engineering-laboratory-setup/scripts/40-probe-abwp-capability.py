#!/usr/bin/env python3
"""Copy Print Layout's local cache and query an Advanced B&W selection."""
import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path


DEFAULT_SOURCE = Path.home() / 'Library/Application Support/com.epson.printlayout/Local Store/picStrage'
QUERY = Path(__file__).with_name('31-query-epl-settings.py')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=DEFAULT_SOURCE)
    parser.add_argument('--output-dir', type=Path, required=True)
    args = parser.parse_args()
    output = args.output_dir.resolve()
    source = args.source.resolve()
    if output == source or source in output.parents or output in source.parents:
        parser.error('output directory must be separate from the source cache')
    output.mkdir(parents=True, exist_ok=False)
    cache = output / 'cache'
    shutil.copytree(source, cache, symlinks=False)
    pic = cache / 'picInfo.json'
    info = json.loads(pic.read_text())
    info['JKEY_PRINTER_CURRENTSET']['JKEY_PAGE_COLOR_TYPE'] = 2
    pic.write_text(json.dumps(info, indent=2) + '\n')
    subprocess.run([sys.executable, str(QUERY), '--pic-folder', str(cache),
                    '--output-dir', str(output / 'result'), '--resolution', '360',
                    '--changed-param', '6'], check=True)


if __name__ == '__main__':
    main()
