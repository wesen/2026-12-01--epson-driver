"""Print one page with the Go program (the app's), or only check: --check reads the printer's state and builds the job.

    .venv/bin/python -I 02-test-print.py PAGE.png --paper matte --size 4x6 [--tone darker] --check
    .venv/bin/python -I 02-test-print.py ... --print      # sends exactly one job, never repeats
"""
import argparse, base64, json, secrets, subprocess, urllib.request
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[6]
ap = argparse.ArgumentParser()
ap.add_argument('page'); ap.add_argument('--paper', required=True); ap.add_argument('--size', required=True); ap.add_argument('--tone')
g = ap.add_mutually_exclusive_group(required=True); g.add_argument('--check', action='store_true'); g.add_argument('--print', action='store_true')
a = ap.parse_args()
token = secrets.token_hex(32)
p = subprocess.Popen([ROOT / 'proofsheet/backend/bin/proofsheet-backend', 'serve'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
p.stdin.write(token + '\n'); p.stdin.flush(); port = json.loads(p.stdout.readline())['port']


def ask(method, path, body=b'', spec=None):
    h = {'Authorization': 'Bearer ' + token}
    if spec: h['X-Proofsheet-Spec'] = base64.b64encode(json.dumps(spec).encode()).decode()
    q = urllib.request.Request(f'http://127.0.0.1:{port}{path}', data=body if method == 'POST' else None, headers=h, method=method)
    return json.load(urllib.request.urlopen(q, timeout=1800))


try:
    found = [f for f in ask('GET', '/api/printer/discover') if 'ET-8550' in f['model'] + f['name'] and f['uri'].startswith('ipps:')]
    assert len(found) == 1, f'{len(found)} printers'
    uri = found[0]['uri']
    print('printer:', found[0]['name'], '| over', uri.split(':')[0])
    s = ask('POST', '/api/printer/state', json.dumps({'uri': uri}).encode())
    print('state:', s['state'], s['reasons'], {i['name']: i['level'] for i in s['inks']})
    im = Image.open(a.page).convert('RGB')
    spec = {'paper': a.paper, 'size': a.size, 'uri': uri, 'width': im.width, 'height': im.height, 'dryRun': not a.print}
    if a.tone:
        spec['bw'] = {'tone': a.tone, 'brightness': 0, 'contrast': 0, 'shadow': 0, 'highlight': 0, 'maxDensity': 0, 'horizontal': 0, 'vertical': 0, 'highlightPoint': 'off'}
    r = ask('POST', '/api/print', im.tobytes(), spec)
    print(r['state'], '|', r['message']); print(r['details'])
finally:
    p.stdin.close(); p.wait(30)
