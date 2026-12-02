#!/usr/bin/env python3
"""Inspect or cancel one explicitly identified IPP job."""
from __future__ import annotations

import argparse
import json
import plistlib
import re
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

TESTS = Path(__file__).resolve().parent / 'ipp-tests'


def validate_uri(uri: str, kind: str) -> None:
    parsed = urlsplit(uri)
    if (parsed.scheme not in {'ipp', 'ipps'} or not parsed.hostname or parsed.username or parsed.password
            or not parsed.path or parsed.path == '/' or parsed.query or parsed.fragment):
        raise ValueError(f'{kind} URI must be an ipp:// or ipps:// URI without credentials, query, or fragment')


def list_active_jobs(printer_uri: str, evidence: Path, *, ipptool: str = 'ipptool') -> dict:
    """List not-completed jobs without inferring which job belongs to the caller."""
    validate_uri(printer_uri, 'printer')
    evidence.mkdir(parents=True, exist_ok=False)
    with (evidence / 'get-jobs.plist').open('wb') as output, (evidence / 'get-jobs.err').open('wb') as errors:
        subprocess.run([ipptool, '-X', '-T', '30', printer_uri, str(TESTS / 'get-jobs.test')],
                       stdout=output, stderr=errors, check=True)
    with (evidence / 'get-jobs.plist').open('rb') as output:
        response = plistlib.load(output)
    tests = response.get('Tests', [])
    if len(tests) != 1 or not tests[0].get('Successful'):
        raise ValueError('Get-Jobs response did not contain one successful test')
    groups = tests[0].get('ResponseAttributes', [])
    if not isinstance(groups, list) or any(not isinstance(group, dict) for group in groups):
        raise ValueError('unexpected Get-Jobs response groups')
    jobs = [group for group in groups if 'job-id' in group or 'job-uri' in group]
    result = {'printer_uri': printer_uri, 'jobs': jobs}
    (evidence / 'jobs.json').write_text(json.dumps(result, indent=2, sort_keys=True) + '\n')
    return result


def operate(job_uri: str, evidence: Path, *, cancel: bool = False, ipptool: str = 'ipptool') -> dict:
    validate_uri(job_uri, 'job')
    evidence.mkdir(parents=True, exist_ok=False)
    receipt = {'job_uri': job_uri, 'cancel': 'not requested', 'state': 'unknown'}
    receipt_path = evidence / 'job-operation.json'

    def record():
        receipt_path.write_text(json.dumps(receipt, indent=2, sort_keys=True) + '\n')

    def run(template: str, log_name: str) -> str:
        with (evidence / log_name).open('w') as log:
            subprocess.run([ipptool, '-tv', '-T', '30', job_uri, str(TESTS / template)],
                           stdout=log, stderr=subprocess.STDOUT, check=True)
        return (evidence / log_name).read_text()

    record()
    if cancel:
        receipt['cancel'] = 'attempting; outcome unknown'
        record()
        try:
            run('cancel-job.test', 'cancel-job.txt')
        except (OSError, subprocess.CalledProcessError):
            receipt['cancel'] = 'failed or outcome unknown; inspect cancel-job.txt'
            record()
            raise
        receipt['cancel'] = 'accepted; final state not yet verified'
        record()
    try:
        log = run('get-job.test', 'get-job.txt')
    except (OSError, subprocess.CalledProcessError):
        receipt['state'] = 'query failed or outcome unknown; inspect get-job.txt'
        record()
        raise
    match = re.search(r'^\s*job-state \(enum\) = (.+)$', log, re.MULTILINE)
    if not match:
        receipt['state'] = 'unknown; job-state was not decoded'
        record()
        raise ValueError('job-state missing from ipptool output')
    receipt['state'] = match.group(1).strip()
    for key in ('job-state-reasons', 'job-impressions-completed'):
        match = re.search(r'^\s*' + key + r' \([^\n]*?\) = (.+)$', log, re.MULTILINE)
        if match:
            receipt[key.replace('-', '_')] = match.group(1).strip()
    record()
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument('--job-uri', help='exact job URI returned by the printer')
    target.add_argument('--printer-uri', help='list this printer’s active jobs')
    parser.add_argument('--evidence', type=Path, required=True, help='new directory for logs and receipt')
    parser.add_argument('--cancel', action='store_true', help='cancel this specific job before checking its state')
    args = parser.parse_args()
    if args.cancel and args.printer_uri:
        parser.error('--cancel requires an exact --job-uri')
    try:
        result = list_active_jobs(args.printer_uri, args.evidence) if args.printer_uri else operate(args.job_uri, args.evidence, cancel=args.cancel)
    except (ValueError, OSError, subprocess.CalledProcessError, plistlib.InvalidFileException) as exc:
        parser.exit(1, f'IPP job operation failed: {exc}; inspect {args.evidence} for details\n')
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
