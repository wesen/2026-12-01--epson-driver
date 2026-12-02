#!/usr/bin/env python3
"""Inspect or cancel one explicitly identified IPP job."""
from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

TESTS = Path(__file__).resolve().parent / 'ipp-tests'


def operate(job_uri: str, evidence: Path, *, cancel: bool = False, ipptool: str = 'ipptool') -> dict:
    parsed = urlsplit(job_uri)
    if (parsed.scheme not in {'ipp', 'ipps'} or not parsed.hostname or parsed.username or parsed.password
            or not parsed.path or parsed.path == '/' or parsed.query or parsed.fragment):
        raise ValueError('job URI must be an ipp:// or ipps:// job URI without credentials, query, or fragment')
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
    parser.add_argument('--job-uri', required=True, help='exact job URI returned by the printer')
    parser.add_argument('--evidence', type=Path, required=True, help='new directory for logs and receipt')
    parser.add_argument('--cancel', action='store_true', help='cancel this specific job before checking its state')
    args = parser.parse_args()
    try:
        result = operate(args.job_uri, args.evidence, cancel=args.cancel)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f'IPP job operation failed: {exc}; inspect {args.evidence} for details\n')
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
