#!/usr/bin/env python3
"""Submit the known CUPS PDF fixture only after verifying the capture queue URI."""
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import uuid

root = Path(__file__).resolve().parents[6]
expected = 'device for ET8550_Research: socket://127.0.0.1:19100/?waiteof=true'
state = subprocess.run(['lpstat', '-v', 'ET8550_Research'], capture_output=True, text=True, check=True)
if state.stdout.strip() != expected or state.stderr:
    raise SystemExit('Research queue URI does not exactly match the loopback capture endpoint.')
ppd = Path('/etc/cups/ppd/ET8550_Research.ppd').read_bytes()
if b'/rastertoescpII.app/' not in ppd:
    raise SystemExit('Research queue is not using the expected Epson native filter.')
fixture = Path('/usr/share/cups/ipptool/document-letter.pdf').read_bytes()
if hashlib.sha256(fixture).hexdigest() != '952d120bdee70d923a41af4f444f7f8318d8e858e1ce1984d6c8f545b03f138d':
    raise SystemExit('System fixture changed; review it before submission.')
stored_sha256 = hashlib.sha256(fixture).hexdigest()
if fixture.startswith(b'\x1f\x8b'):
    fixture = gzip.decompress(fixture)
if not fixture.startswith(b'%PDF-'):
    raise SystemExit('Decoded fixture is not a PDF.')
out = root / 'artifacts/experiments' / uuid.uuid4().hex
out.mkdir(parents=True)
source = out / 'input.pdf'
source.write_bytes(fixture)
command = ['lp', '-d', 'ET8550_Research', '-t', 'ET8550 capture-only baseline', '-o', 'PageSize=Letter', '-o', 'page-ranges=1', str(source)]
p = subprocess.run(command, capture_output=True, text=True)
(out / 'submission.json').write_text(json.dumps({'argv': command, 'uri_check': state.stdout,
    'ppd_sha256': hashlib.sha256(ppd).hexdigest(), 'input_sha256': hashlib.sha256(fixture).hexdigest(), 'stored_fixture_sha256': stored_sha256,
    'returncode': p.returncode, 'stdout': p.stdout, 'stderr': p.stderr}, indent=2) + '\n')
print(out)
print(p.stdout, p.stderr)
raise SystemExit(p.returncode)
