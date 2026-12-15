#!/usr/bin/env python3
"""Show which paper sizes and paper types each feeder of a printer takes, from the printer's own table.

Only reads (IPP Get-Printer-Attributes). Nothing is printed. Needs ipptool (CUPS).

    python3 01-feeder-limits.py ipps://NAME.local:631/ipp/print
"""
import collections, plistlib, subprocess, sys, tempfile

ASK = '''{ OPERATION Get-Printer-Attributes GROUP operation-attributes-tag ATTR charset attributes-charset utf-8
ATTR naturalLanguage attributes-natural-language en ATTR uri printer-uri $uri
ATTR keyword requested-attributes media-col-database,media-col-ready STATUS successful-ok }'''
SIZES = {(10160, 15240): '4x6', (12700, 17780): '5x7', (20320, 25400): '8x10', (21590, 27940): 'letter', (21000, 29700): 'a4', (27940, 35560): '11x14', (33020, 48260): '13x19'}

with tempfile.NamedTemporaryFile('w', suffix='.test') as f:
    f.write(ASK); f.flush()
    got = plistlib.loads(subprocess.run(['ipptool', '-tX', sys.argv[1], f.name], stdout=subprocess.PIPE, check=True).stdout)
attr = {k: v for group in got['Tests'][0]['ResponseAttributes'] for k, v in group.items()}


def table(rows):
    by = collections.defaultdict(lambda: collections.defaultdict(set))
    for m in rows if isinstance(rows, list) else [rows]:
        size = (m['media-size']['x-dimension'], m['media-size']['y-dimension'])
        if isinstance(size[0], int):                                   # not a range of custom sizes
            by[m['media-source']][m['media-type']].add(SIZES.get(size, 'other'))
    for source, types in by.items():
        print(source)
        for name, sizes in sorted(types.items()):
            print(f'   {name:28} {" ".join(sorted(sizes))}')


print('--- takes'); table(attr['media-col-database'])
print('--- set on the printer now'); table(attr['media-col-ready'])
