#!/usr/bin/env python3
"""Validate or submit an existing ESC/P-R2 stream over IPP."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import subprocess
from urllib.parse import urlsplit

TESTS = Path(__file__).resolve().parent / "ipp-tests"
MIME = "application/vnd.epson.escpr"
MEDIA = ("na_letter_8.5x11in", "na_index-4x6_4x6in", "iso_a4_210x297mm", "na_5x7_5x7in", "na_govt-letter_8x10in")


def send(stream: Path, evidence: Path, printer_uri: str, *, submit: bool = False,
         ipptool: str = "ipptool", media: str = "na_letter_8.5x11in") -> dict:
    """Validate the job ticket, optionally submitting the supplied stream.

    IPP Validate-Job validates attributes only; it does not inspect stream bytes.
    """
    parsed = urlsplit(printer_uri)
    if parsed.scheme not in {"ipp", "ipps"} or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("printer URI must be an ipp:// or ipps:// URI without credentials")
    if not stream.is_file() or stream.stat().st_size == 0:
        raise ValueError("stream must be a nonempty file")
    if media not in MEDIA:
        raise ValueError(f"unsupported IPP media: {media}")
    # An existing receipt may describe a Print-Job whose outcome is unknown.
    # Refuse to overwrite it or its logs with another operation.
    evidence.mkdir(parents=True, exist_ok=False)
    digest = hashlib.sha256()
    with stream.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    receipt = {"printer_uri": printer_uri, "document_format": MIME, "media": media, "sha256": digest.hexdigest(),
               "validation": "not attempted", "submission": "not attempted"}
    receipt_path = evidence / "submission.json"

    def record():
        receipt_path.write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n")

    def run(test: str, output: str, *, include_file: bool):
        command = [ipptool, "-tv", "-L", "-T", "30", "-d", f"media={media}"]
        if include_file:
            command.extend(["-f", str(stream.resolve())])
        command.extend([printer_uri, str(TESTS / test)])
        with (evidence / output).open("w") as log:
            subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, check=True)

    def capture_job_identity():
        log_path = evidence / 'print-job.txt'
        if not log_path.exists():
            return
        log = log_path.read_text(errors='replace')
        uri = re.search(r'^\s*job-uri \(uri\) = (\S+)$', log, re.MULTILINE)
        job_id = re.search(r'^\s*job-id \(integer\) = (\d+)$', log, re.MULTILINE)
        if uri:
            receipt['job_uri'] = uri.group(1)
        if job_id:
            receipt['job_id'] = int(job_id.group(1))

    record()
    try:
        run("validate-escpr.test", "validate-job.txt", include_file=False)
    except (OSError, subprocess.CalledProcessError):
        receipt["validation"] = "failed"
        record()
        raise
    receipt["validation"] = "accepted attributes, possibly with substitutions; stream not checked"
    record()
    if submit:
        try:
            run("print-escpr.test", "print-job.txt", include_file=True)
        except (OSError, subprocess.CalledProcessError):
            capture_job_identity()
            receipt["submission"] = "failed or outcome unknown; inspect print-job.txt before retrying"
            record()
            raise
        capture_job_identity()
        receipt["submission"] = "accepted by IPP; physical output unverified"
        record()
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stream", type=Path)
    parser.add_argument("evidence", type=Path)
    parser.add_argument("--printer-uri", default=os.environ.get("EPS_PRINTER_URI"), required=not os.environ.get("EPS_PRINTER_URI"))
    parser.add_argument("--confirm-submit", action="store_true")
    parser.add_argument("--media", choices=MEDIA, default=MEDIA[0])
    args = parser.parse_args()
    try:
        result = send(args.stream, args.evidence, args.printer_uri, submit=args.confirm_submit, media=args.media)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"IPP operation failed: {exc}; inspect {args.evidence} for details\n")
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
