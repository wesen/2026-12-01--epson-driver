#!/usr/bin/env python3
"""Clean the print head once. This uses ink.

The commands are those of Epson's Mac program `commandtoescp` for the ET-8550 (cleaning
type 6). The lines before them are those of every working print job here. Run the nozzle
check afterwards. Needs --yes, and it never repeats by itself.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from epson_nozzle_check import ENTER, EXIT, RESET, START, clock, remote
from epson_print import ROOT, not_ready, printer_state, wait
from epson_submit import send


def build(now: time.struct_time) -> bytes:
    return START + RESET + RESET + ENTER + remote(b'TI', clock(now)) + remote(b'CH', bytes(2)) + EXIT


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--yes', action='store_true', help='really clean (uses ink)')
    p.add_argument('--printer', default=os.environ.get('EPS_PRINTER_URI'), help='ipps:// address, or set EPS_PRINTER_URI')
    p.add_argument('--work', type=Path, help='new folder for the job files (default: a new one under artifacts/)')
    args = p.parse_args()
    if not args.yes:
        print('Nothing was sent. Cleaning uses ink: add --yes to do it.')
        return 0
    if not args.printer:
        p.error('--printer (or EPS_PRINTER_URI) is needed')
    if reason := not_ready(printer_state(args.printer)):
        print(f'Not cleaned: {reason}.', file=sys.stderr)
        return 1
    if args.work:
        work = args.work
    else:
        (ROOT / 'artifacts/prints').mkdir(parents=True, exist_ok=True)
        work = Path(tempfile.mkdtemp(prefix=time.strftime('%Y%m%d-%H%M%S-clean-'), dir=ROOT / 'artifacts/prints')) / 'job'
    if work.exists():
        p.error(f'{work} already exists')
    work.mkdir(parents=True)
    job = work / 'job.escpr'
    job.write_bytes(build(time.localtime()))
    try:
        receipt = send(job, work / 'submission', args.printer, submit=True)
        print(f"Sent as job {receipt.get('job_id')}. Waiting...", flush=True)
        status = wait(receipt['job_uri'], work / 'status', args.printer)
    except (KeyError, ValueError, OSError, subprocess.SubprocessError) as exc:
        print(f'Not confirmed: {exc}. The printer may be cleaning. Do not send it again without checking.', file=sys.stderr)
        return 1
    print(f"The printer says the job is {status['state']}. It may still be cleaning.")
    return 0 if status['state'] == 'completed' else 1


if __name__ == '__main__':
    raise SystemExit(main())
