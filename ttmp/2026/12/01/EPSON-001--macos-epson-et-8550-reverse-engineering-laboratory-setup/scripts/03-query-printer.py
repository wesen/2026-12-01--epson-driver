#!/usr/bin/env python3
"""Bounded discovery plus a read-only IPP capability query to the observed host."""
import json
import subprocess
from pathlib import Path
out = Path(__file__).resolve().parents[6] / 'artifacts/inventory'
out.mkdir(parents=True, exist_ok=True)
cmd = ['dns-sd', '-L', 'EPSON ET-8550 Series', '_ipps._tcp', 'local.']
try:
    p = subprocess.run(cmd, capture_output=True, timeout=5)
    discovery = p.stdout + p.stderr
except subprocess.TimeoutExpired as e:
    discovery = (e.stdout or b'') + (e.stderr or b'')
(out / 'bonjour.txt').write_bytes(discovery)
cmd = ['ipptool', '-T', '10', '-tv', 'ipp://EPSON5ADBED.local.:631/ipp/print', '/usr/share/cups/ipptool/get-printer-attributes.test']
try:
    p = subprocess.run(cmd, capture_output=True, timeout=20)
    (out / 'printer-attributes.txt').write_bytes(p.stdout + p.stderr)
    (out / 'query-result.json').write_text(json.dumps({'argv': cmd, 'returncode': p.returncode}, indent=2))
    raise SystemExit(p.returncode)
except subprocess.TimeoutExpired:
    raise SystemExit('IPP query exceeded 20 seconds; printer reachability is unconfirmed.')
