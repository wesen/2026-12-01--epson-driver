#!/usr/bin/env python3
"""Generate an RGB PNG and try one bounded, loopback-only CUPS submission."""
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import time
import uuid
import zlib

root = Path(__file__).resolve().parents[6]
out = root / 'artifacts/image-probes' / uuid.uuid4().hex
out.mkdir(parents=True)
def run(*args):
    return subprocess.run(args, capture_output=True, text=True, check=True).stdout
expected = 'device for ET8550_Research: socket://127.0.0.1:19100/?waiteof=true'
if run('lpstat', '-v', 'ET8550_Research').strip() != expected:
    raise SystemExit('Unexpected destination; refusing submission')
if run('lpstat', '-o', 'ET8550_Research').strip():
    raise SystemExit('Research queue has pending jobs')
def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
rows = b''.join(b'\0' + bytes(v for x in range(256) for v in (x, y, (x+y)//2)) for y in range(256))
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB',256,256,8,2,0,0,0)) + chunk(b'IDAT',zlib.compress(rows)) + chunk(b'IEND',b'')
source = out / 'rgb-gradient.png'
source.write_bytes(png)
job = None
try:
    run('cupsenable', 'ET8550_Research')
    submission = run('lp','-d','ET8550_Research','-t','RGB image capture probe','-o','PageSize=Letter','-o','fit-to-page',str(source))
    (out / 'submission.txt').write_text(submission)
    job = re.search(r'ET8550_Research-\d+', submission).group()
    states = []
    for _ in range(4):
        time.sleep(5)
        states.append(run('lpstat','-o','ET8550_Research'))
        if not states[-1].strip():
            break
    (out / 'result.json').write_text(json.dumps({'job':job,'input_sha256':hashlib.sha256(png).hexdigest(),'states':states},indent=2)+'\n')
finally:
    if job:
        subprocess.run(['cancel',job],capture_output=True)
    run('cupsdisable','-r','Capture-only laboratory paused; start local capture service before resuming','ET8550_Research')
print(out)
