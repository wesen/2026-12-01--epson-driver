#!/usr/bin/env python3
"""Print a photo on the ET-8550, in color or Epson's Advanced Black & White.

Prints one copy right away. --dry-run builds the job without printing.

  epson_print.py photo.jpg
  epson_print.py photo.jpg --bw --contrast 10
  epson_print.py photo.jpg --bw --horizontal 20 --dry-run
"""
from __future__ import annotations

import argparse
import contextlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from epson_job import operate
from epson_native import PAGE_SIZES, build as build_native
from epson_submit import send
from escprctl import QUALITY_HEADER, quality_record
from escpr_abwp_candidate import JOB_START
from escpr_abwp_full import build as add_commands
from escpr_image import prepare_rgb
from escpr_photo_rect import mark

TESTS = Path(__file__).resolve().parent / 'ipp-tests'
ROOT = Path(__file__).resolve().parents[1]
# Names follow Epson Print Layout. Each uses print quality 2, except ultra-glossy (1).
PAPERS = {'premium-glossy': 'PMPHOTO_HIGH', 'premium-semigloss': 'PSGLOS_HIGH', 'photo-paper-glossy': 'LCPP_HIGH',
          'ultra-glossy': 'PLATINA_NORMAL', 'matte': 'PMMATT_HIGH',
          'velvet-fine-art': 'VELVET_FINE_HIGH', 'photo-quality-ink-jet': 'SFINE_HIGH'}
# The Linux driver sends Matte's number (5) for these. The Mac driver's table (CmdData, key Media) has:
MAC_NUMBERS = {'velvet-fine-art': 25, 'photo-quality-ink-jet': 29}
NO_BW = {'photo-quality-ink-jet'}         # Epson does not allow Advanced B&W on it
SIZES = {'4x6': '4X6FULL', '5x7': '2L', '8x10': '8x10', 'letter': 'Letter', 'a4': 'A4'}
TESTED = {('premium-glossy', '4x6'), ('premium-semigloss', '4x6'), ('photo-paper-glossy', '4x6'), ('matte', '4x6')}      # B&W, printed and compared with Epson Print Layout by eye
SLOT = 'RearPaperFeed'
PAPER_PROBLEMS = ('media-empty', 'media-needed', 'media-jam')      # these stop a job, even when reported as warnings
TONES = {'darkest': 240, 'darker': 220, 'dark': 200, 'normal': 180, 'light': 160}
HIGHLIGHT_POINT = {'off': 0, 'on': 1, 'full-page': 2}
SLIDERS = {'brightness': (-25, 25, 'brightness'), 'contrast': (-25, 25, 'contrast'),
           'shadow': (-25, 25, 'shadow'), 'highlight': (-25, 25, 'highlight'),
           'max-density': (-50, 0, 'density'), 'horizontal': (-75, 75, 'circle_x'), 'vertical': (-75, 75, 'circle_y')}


def whole(low: int, high: int):
    def check(text: str) -> int:
        try:
            value = int(text)
        except ValueError:
            raise argparse.ArgumentTypeError('must be a whole number') from None
        if not low <= value <= high:
            raise argparse.ArgumentTypeError(f'must be between {low} and {high}')
        return value
    return check


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('photo', type=Path)
    p.add_argument('--paper', choices=PAPERS, default='premium-glossy', help='paper type (default: %(default)s)')
    p.add_argument('--size', choices=SIZES, default='4x6', help='paper size, rear feeder (default: %(default)s)')
    p.add_argument('--fill', action='store_true', help='fill the printable area and crop (default: show the whole photo)')
    p.add_argument('--bw', action='store_true', help='Advanced Black & White')
    p.add_argument('--tone', choices=TONES, help='B&W tone (default: darker, as Epson does)')
    for name, (low, high, _) in SLIDERS.items():
        p.add_argument('--' + name, type=whole(low, high), help=f'B&W, {low} to {high}' + (' (tint)' if name in ('horizontal', 'vertical') else ''))
    p.add_argument('--highlight-point', choices=HIGHLIGHT_POINT, help='B&W; "on" covers the photo only')
    p.add_argument('--one-direction', action='store_true', help='print in one head direction only: slower, may reduce banding')
    p.add_argument('--printer', default=os.environ.get('EPS_PRINTER_URI'), help='ipps:// address, or set EPS_PRINTER_URI')
    p.add_argument('--dry-run', action='store_true', help='build the job but do not print')
    p.add_argument('--work', type=Path, help='new folder for the job files (default: a new one under artifacts/)')
    return p


def bw_settings(args: argparse.Namespace) -> dict[str, int]:
    """B&W settings the user gave. Raises if they need --bw."""
    given = {field: getattr(args, name.replace('-', '_')) for name, (_, _, field) in SLIDERS.items()}
    given['gamma'] = TONES[args.tone] if args.tone else None
    given['highlight_point'] = HIGHLIGHT_POINT[args.highlight_point] if args.highlight_point else None
    given = {k: v for k, v in given.items() if v is not None}
    if args.bw and args.paper in NO_BW:
        raise ValueError(f'Epson does not allow Advanced B&W on {args.paper}')
    if given and not args.bw:
        raise ValueError('these settings need --bw: ' + ', '.join(sorted(given)))
    return given


def rotation_for(photo: Path) -> int:
    """Turn landscape photos so they fill a portrait sheet."""
    image, _ = prepare_rgb(photo)
    return 90 if image.width > image.height else 0


@contextlib.contextmanager
def quiet(log: Path):
    """Send output, including that of started programs, to a log file."""
    sys.stdout.flush(), sys.stderr.flush()
    saved = os.dup(1), os.dup(2)
    with log.open('wb') as handle:
        os.dup2(handle.fileno(), 1), os.dup2(handle.fileno(), 2)
        try:
            yield
        finally:
            sys.stdout.flush(), sys.stderr.flush()
            for old, fd in zip(saved, (1, 2)):
                os.dup2(old, fd), os.close(old)


def set_paper_number(data: bytes, number: int) -> bytes:
    at = quality_record(data).offset + len(QUALITY_HEADER)
    return data[:at] + bytes([number]) + data[at + 1:]


def set_one_direction(data: bytes) -> bytes:
    """Last byte of j-setj: 0 is both directions, 1 is one (names from Epson's Linux header)."""
    start = data.find(JOB_START)
    at = start + len(JOB_START) + 21
    if start < 0 or data[at] != 0:
        raise ValueError('the job does not have the expected print direction')
    return data[:at] + b'\x01' + data[at + 1:]


def make_job(args: argparse.Namespace, work: Path) -> Path:
    size = SIZES[args.size]
    settings = bw_settings(args)
    photo_only = settings.get('highlight_point') == HIGHLIGHT_POINT['on']
    os.environ['EPS_MEDIA_TYPE'], os.environ['EPS_INPUT_SLOT'] = PAPERS[args.paper], SLOT
    base = build_native(args.photo, work, 0, 0, 0, page_size=size, rotation=rotation_for(args.photo),
                        sizing='fill' if args.fill else 'fit', preview=True, resolution=360, keep_white_rows=photo_only)
    data = base.read_bytes()
    if args.paper in MAC_NUMBERS:
        data = set_paper_number(data, MAC_NUMBERS[args.paper])
    data = add_commands(data, bw=args.bw, **settings)
    if photo_only:
        data = mark(data, tuple(json.loads((work / 'raster.json').read_text())['photo_rect']))
    if args.one_direction:
        data = set_one_direction(data)
    job = work / 'job.escpr'
    with job.open('xb') as handle:
        handle.write(data)
    return job


def printer_state(uri: str) -> dict[str, str]:
    out = subprocess.run(['ipptool', '-tv', '-T', '20', uri, str(TESTS / 'get-printer.test')], capture_output=True, text=True, timeout=40).stdout
    return dict(re.findall(r'^\s*(printer-state|printer-state-reasons|queued-job-count) \([^)]*(?:\([^)]*\))?\) = (.+)$', out, re.MULTILINE))


def not_ready(state: dict[str, str]) -> str | None:
    """Why the printer can't take a job now, or None."""
    if 'printer-state' not in state:
        return 'the printer did not answer'
    if state['printer-state'] != 'idle':
        return 'the printer is ' + state['printer-state']
    if state.get('queued-job-count', '0') != '0':
        return f"the printer already has {state['queued-job-count']} job(s)"
    bad = [r for r in state.get('printer-state-reasons', 'none').split(',')
           if r != 'none' and (r.startswith(PAPER_PROBLEMS) or not r.endswith(('-warning', '-report')))]
    return 'the printer reports ' + ', '.join(bad) if bad else None


def wait(job_uri: str, work: Path, printer: str, limit: float = 300, step: float = 5) -> dict:
    start, n, said, failed = time.monotonic(), 0, False, 0
    while True:
        n += 1
        try:
            status = operate(job_uri, work / f'status-{n}')
        except (ValueError, OSError, subprocess.SubprocessError):
            failed += 1
            if failed >= 6 or time.monotonic() - start > limit:
                raise
            time.sleep(step)
            continue
        failed = 0
        if status['state'] in ('completed', 'canceled', 'aborted') or time.monotonic() - start > limit:
            return status
        if not said and any(r.startswith(PAPER_PROBLEMS) for r in printer_state(printer).get('printer-state-reasons', '').split(',')):
            said = True
            print('The printer needs paper, or paper is jammed. The job is still waiting in the printer.', flush=True)
        time.sleep(step)


def verdict(status: dict) -> tuple[bool, str]:
    if status['state'] == 'completed' and status.get('job_impressions_completed') == '1':
        return True, 'Printed: the printer reports 1 page. Please check the sheet.'
    if status['state'] == 'completed':
        return False, 'The printer says the job is complete, but it reports no page. Check whether a sheet came out before retrying.'
    return False, f"Not confirmed: the job is {status['state']}. It may still print, so check the printer before retrying."


def main() -> int:
    p = parser()
    args = p.parse_args()
    try:
        bw_settings(args)
    except ValueError as exc:
        p.error(str(exc))
    if not args.photo.is_file():
        p.error(f'no such photo: {args.photo}')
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
        work = Path(tempfile.mkdtemp(prefix=time.strftime('%Y%m%d-%H%M%S-'), dir=ROOT / 'artifacts/prints')) / 'job'
    if work.exists():
        p.error(f'{work} already exists')
    if not work.resolve().is_relative_to(ROOT):
        p.error(f'--work must be inside {ROOT}, because the Epson filter only reads files there')
    work.mkdir(parents=True)
    if not args.bw or (args.paper, args.size) not in TESTED:
        print(f'Note: {args.paper} at {args.size} in {"B&W" if args.bw else "color"} has not been compared with Epson Print Layout yet.', flush=True)
    print('Building the job...', flush=True)
    try:
        with quiet(work / 'build.log'):
            job = make_job(args, work)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        print(f'Not printed: {exc}\nDetails: {work / "build.log"}', file=sys.stderr)
        return 1
    print(f'Job built: {job}\nPreview:   {work / "raster-preview.png"}')
    (work / 'settings.json').write_text(json.dumps({'photo': str(args.photo), 'paper': args.paper, 'size': args.size, 'bw': args.bw, **bw_settings(args)}, indent=2) + '\n')
    if args.dry_run:
        print('Dry run: nothing was printed.')
        return 0
    if reason := not_ready(printer_state(args.printer)):
        print(f'Not printed: {reason}.', file=sys.stderr)
        return 1
    try:
        receipt = send(job, work / 'submission', args.printer, submit=True, media=PAGE_SIZES[SIZES[args.size]][2])
        if 'job_uri' not in receipt:
            print('Sent, but the printer gave no job number. Check the printer before retrying.', file=sys.stderr)
            return 1
        print(f"Sent as job {receipt.get('job_id', '?')}. Waiting...")
        ok, text = verdict(wait(receipt['job_uri'], work / 'status', args.printer))
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        print(f'Not confirmed: {exc}. A page may have printed. Check the printer before retrying.', file=sys.stderr)
        return 1
    print(text, file=None if ok else sys.stderr)
    return 0 if ok else 1


if __name__ == '__main__':
    raise SystemExit(main())
