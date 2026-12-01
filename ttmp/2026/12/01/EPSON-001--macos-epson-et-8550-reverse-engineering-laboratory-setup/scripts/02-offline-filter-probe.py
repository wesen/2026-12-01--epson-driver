#!/usr/bin/env python3
"""Run the installed CUPS filter chain into a local file; never invoke a backend."""
import argparse
import sys
import uuid
import gzip
import hashlib
import json
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--execute', action='store_true', help='Run filters; known to crash Epson pdftopdf2 13.50 on this host')
args = parser.parse_args()

root = Path(__file__).resolve().parents[6]
out = root / 'artifacts/offline-filter' / uuid.uuid4().hex
out.mkdir(parents=True, exist_ok=True)
stored = Path('/usr/share/cups/ipptool/document-letter.pdf').read_bytes()
fixture = gzip.decompress(stored) if stored.startswith(b'\x1f\x8b') else stored
if not fixture.startswith(b'%PDF-'):
    raise SystemExit('Fixture is not a PDF')
source = out / 'input.pdf'
source.write_bytes(fixture)
command = ['/usr/sbin/cupsfilter', '-p', '/etc/cups/ppd/EPSON_ET_8550_Series.ppd',
           '-i', 'application/pdf', '-m', 'printer/EPSON_ET_8550_Series', '-e', str(source)]
meta = {'argv': command, 'input_sha256': hashlib.sha256(source.read_bytes()).hexdigest()}
plan = subprocess.run([command[0], '--list-filters', *command[1:]], capture_output=True, timeout=20)
meta['plan'] = {'returncode': plan.returncode, 'stdout': plan.stdout.decode(errors='replace'), 'stderr': plan.stderr.decode(errors='replace')}
if not args.execute:
    print(json.dumps(meta, indent=2))
    sys.exit(plan.returncode)
with (out / 'output.prn').open('wb') as output, (out / 'stderr.txt').open('wb') as errors:
    try:
        result = subprocess.run(command, stdout=output, stderr=errors, timeout=45)
        meta['returncode'] = result.returncode
    except subprocess.TimeoutExpired:
        meta['error'] = 'Filter execution timed out after 45 seconds; partial output is not a valid capture.'
content = (out / 'output.prn').read_bytes()
meta.update(size=len(content), sha256=hashlib.sha256(content).hexdigest(), prefix_hex=content[:64].hex())
(out / 'result.json').write_text(json.dumps(meta, indent=2) + '\n')
print(json.dumps(meta, indent=2))
sys.exit(0 if meta.get('returncode') == 0 and content else 1)
