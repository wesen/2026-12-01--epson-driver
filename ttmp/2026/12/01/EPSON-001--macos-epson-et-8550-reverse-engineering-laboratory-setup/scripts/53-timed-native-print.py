#!/usr/bin/env python3
"""Print one ESC/P-R2 stream and log how the job progresses over time.

This sends a real job. It calls tools/epson_submit.py for the upload, and every
few seconds records the printer's job list, the printer state and the size of
the TCP send queue. If the job has not finished by --limit seconds, the job is
left alone and the script only reports that; cancel with tools/epson_job.py.
"""
import argparse, json, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[6]
CUPS_TESTS = Path('/usr/share/cups/ipptool')
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('stream', type=Path)
parser.add_argument('evidence', type=Path, help='new directory')
parser.add_argument('--printer-uri', required=True)
parser.add_argument('--media', default='na_letter_8.5x11in')
parser.add_argument('--limit', type=float, default=540)
args = parser.parse_args()
args.evidence.mkdir(parents=True)

def send_queue():
    out = subprocess.run(['netstat', '-an', '-p', 'tcp'], capture_output=True, text=True).stdout
    return [int(f[2]) for f in (line.split() for line in out.splitlines())
            if len(f) >= 6 and f[4].endswith('.631') and f[5] == 'ESTABLISHED']

def printer():
    try:
        out = subprocess.run(['ipptool', '-T', '5', '-tv', args.printer_uri,
                              str(CUPS_TESTS / 'get-printer-attributes.test')],
                             capture_output=True, text=True, timeout=15).stdout
    except subprocess.TimeoutExpired:
        return {'error': 'status query timed out'}
    wanted = ('printer-state (', 'printer-state-reasons (', 'printer-alert-description (')
    return {line.split(' (')[0].strip(): line.split(' = ', 1)[1]
            for line in out.splitlines() if line.strip().startswith(wanted)}

start = time.monotonic()
upload = subprocess.Popen([sys.executable, str(ROOT / 'tools/epson_submit.py'), str(args.stream),
                           str(args.evidence / 'submission'), '--printer-uri', args.printer_uri,
                           '--media', args.media, '--confirm-submit'],
                          stdout=(args.evidence / 'submit.out').open('w'), stderr=subprocess.STDOUT)
uploaded = None
with (args.evidence / 'timeline.jsonl').open('w') as log:
    while (now := time.monotonic() - start) < args.limit:
        if uploaded is None and upload.poll() is not None:
            uploaded = round(now, 1)
        row = {'t': round(now, 1), 'upload_exit': upload.poll(), 'send_queue': send_queue(), **printer()}
        log.write(json.dumps(row) + '\n'); log.flush()
        if upload.poll() is not None and row.get('printer-state') in ('idle', 'stopped'):
            break
        time.sleep(3)
summary = {'bytes': args.stream.stat().st_size, 'upload_exit': upload.poll(),
           'upload_seconds': uploaded, 'total_seconds': round(time.monotonic() - start, 1),
           'final_state': row}
(args.evidence / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n')
print(json.dumps(summary, indent=2))
