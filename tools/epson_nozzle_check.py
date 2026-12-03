#!/usr/bin/env python3
"""Print the printer's own nozzle check pattern.

The commands and their order are those of Epson's Mac program `commandtoescp` for the
ET-8550 (nozzle check type 23). The lines before them are those of every working print
job here. It only prints a pattern. It never cleans the print head.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from epson_print import ROOT, not_ready, printer_state, wait
from epson_submit import MEDIA, send

START = bytes(3) + b'\x1b\x01@EJL 1284.4\n@EJL     \n'
RESET, ENTER, EXIT = b'\x1b@', b'\x1b(R\x08\x00\x00REMOTE1', b'\x1b\x00\x00\x00'
FEEDERS = {'auto': 0x01fe, 'rear': 0x0100}      # auto is what Epson sends; rear is what our print jobs send


def remote(name: bytes, data: bytes = b'') -> bytes:
    return name + len(data).to_bytes(2, 'little') + data


def clock(now: time.struct_time) -> bytes:
    return b'\x00' + now.tm_year.to_bytes(2, 'big') + bytes((now.tm_mon, now.tm_mday, now.tm_hour, now.tm_min, min(now.tm_sec, 59)))


def build(now: time.struct_time, feeder: str = 'auto') -> bytes:
    return (START + RESET + RESET
            + ENTER + remote(b'TI', clock(now)) + remote(b'JS', bytes(4)) + remote(b'PP', b'\x00' + FEEDERS[feeder].to_bytes(2, 'big'))
            + remote(b'NC', bytes(2)) + EXIT
            + b'\r\n\r\n'
            + ENTER + remote(b'VI', bytes(2)) + remote(b'LD') + EXIT + b'\x0c'
            + RESET + RESET + ENTER + remote(b'JE', bytes(1)) + EXIT)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--feeder', choices=FEEDERS, default='auto', help='where to take paper from (default: %(default)s, the printer chooses)')
    p.add_argument('--media', choices=MEDIA, default=MEDIA[0], help='paper size (default: %(default)s)')
    p.add_argument('--printer', default=os.environ.get('EPS_PRINTER_URI'), help='ipps:// address, or set EPS_PRINTER_URI')
    p.add_argument('--dry-run', action='store_true', help='build the job but do not print')
    p.add_argument('--work', type=Path, help='new folder for the job files (default: a new one under artifacts/)')
    args = p.parse_args()
    if not args.dry_run:
        if not args.printer:
            p.error('--printer (or EPS_PRINTER_URI) is needed to print')
        if reason := not_ready(printer_state(args.printer)):
            print(f'Not printed: {reason}.', file=sys.stderr)
            return 1
    if args.work:
        work = args.work
    else:
        (ROOT / 'artifacts/prints').mkdir(parents=True, exist_ok=True)
        work = Path(tempfile.mkdtemp(prefix=time.strftime('%Y%m%d-%H%M%S-nozzle-'), dir=ROOT / 'artifacts/prints')) / 'job'
    if work.exists():
        p.error(f'{work} already exists')
    work.mkdir(parents=True)
    job = work / 'job.escpr'
    job.write_bytes(build(time.localtime(), args.feeder))
    print(f'Job built: {job}')
    if args.dry_run:
        print('Dry run: nothing was printed.')
        return 0
    try:
        receipt = send(job, work / 'submission', args.printer, submit=True, media=args.media)
        print(f"Sent as job {receipt.get('job_id')}. Waiting...", flush=True)
        status = wait(receipt['job_uri'], work / 'status', args.printer, limit=180)
    except (KeyError, ValueError, OSError, subprocess.SubprocessError) as exc:
        print(f'Not confirmed: {exc}. A page may have printed. Check the printer before retrying.', file=sys.stderr)
        return 1
    # The ET-8550 reports 0 pages for a nozzle check, even when the pattern prints.
    print(f"The printer says the job is {status['state']}. Look at the pattern: gaps in the lines mean clogged nozzles.")
    return 0 if status['state'] == 'completed' else 1


if __name__ == '__main__':
    raise SystemExit(main())
