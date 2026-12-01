#!/usr/bin/env python3
"""Capture one Print Layout job plus pre-backend Epson filter diagnostics.

The registered Epson queue is redirected to a loopback-only AppSocket sink. The
script waits for one new job, observes its filter processes for a bounded time,
then disables and purges the job before restoring the physical DNS-SD URI.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import signal
import shutil
import subprocess
import sys
import time


ROOT = Path(__file__).resolve().parents[6]
QUEUE = "EPSON_ET_8550_Series"
ORIGINAL_URI = (
    "dnssd://EPSON%20ET-8550%20Series._ipps._tcp.local./"
    "?uuid=cfe92100-67c4-11d4-a45f-64c6d25adbed"
)
CAPTURE_URI = "socket://127.0.0.1:19100/?waiteof=true"
FILTER_NAMES = ("pdftopdf2", "rastertoescpII")


def run(argv: list[str], *, check: bool = True, timeout: float = 15) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        argv, capture_output=True, text=True, check=check, timeout=timeout
    )


def write_command(path: Path, argv: list[str], *, timeout: float = 15) -> None:
    try:
        result = run(argv, check=False, timeout=timeout)
        text = f"$ {' '.join(argv)}\nexit={result.returncode}\n{result.stdout}{result.stderr}"
    except subprocess.TimeoutExpired as exc:
        text = f"$ {' '.join(argv)}\nTIMEOUT after {timeout}s\n{exc.stdout or ''}{exc.stderr or ''}"
    path.write_text(text)


def device_uri() -> str:
    result = run(["lpstat", "-v", QUEUE])
    prefix = f"device for {QUEUE}: "
    if not result.stdout.startswith(prefix):
        raise RuntimeError(f"Unexpected lpstat output: {result.stdout!r}")
    return result.stdout[len(prefix) :].strip()


def jobs() -> set[str]:
    result = run(["lpstat", "-o", QUEUE], check=False)
    return {
        line.split()[0]
        for line in result.stdout.splitlines()
        if line.startswith(f"{QUEUE}-")
    }


def process_snapshot() -> tuple[str, dict[int, str]]:
    result = run(["ps", "-axo", "pid,ppid,user,state,etime,command"], check=False)
    matches: dict[int, str] = {}
    for line in result.stdout.splitlines():
        if any(name in line for name in FILTER_NAMES):
            fields = line.strip().split(None, 1)
            if fields and fields[0].isdigit():
                matches[int(fields[0])] = line
    return result.stdout, matches


def collect_pid(diagnostics: Path, pid: int, line: str) -> None:
    pid_dir = diagnostics / f"pid-{pid}"
    pid_dir.mkdir(exist_ok=True)
    (pid_dir / "first-seen.txt").write_text(line + "\n")
    write_command(pid_dir / "process.txt", ["ps", "-ww", "-p", str(pid), "-o", "pid,ppid,user,state,etime,command"])
    write_command(pid_dir / "open-files.txt", ["lsof", "-nP", "-p", str(pid)])
    write_command(
        pid_dir / "sample.txt",
        ["sample", str(pid), "1", "1"],
        timeout=5,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--job-timeout", type=float, default=60)
    parser.add_argument("--observe-seconds", type=float, default=8)
    args = parser.parse_args()
    if args.job_timeout <= 0 or args.observe_seconds <= 0:
        parser.error("timeouts must be positive")

    output = args.output.resolve()
    if output.exists():
        raise SystemExit(f"Refusing existing output path: {output}")
    if device_uri() != ORIGINAL_URI:
        raise SystemExit("Registered Epson queue is not on the expected original URI.")
    baseline_jobs = jobs()
    if baseline_jobs:
        raise SystemExit(f"Refusing to arm with existing jobs: {sorted(baseline_jobs)}")

    started = datetime.now(timezone.utc)
    capture = subprocess.Popen(
        [
            str(ROOT / ".venv/bin/python"),
            str(ROOT / "tools/capture_only.py"),
            "--output",
            str(output),
        ]
    )
    restored = False
    observed_job: str | None = None
    diagnostics: Path | None = None
    try:
        deadline = time.monotonic() + 10
        while not (output / "session.json").exists():
            if capture.poll() is not None:
                raise RuntimeError("Capture service exited during startup.")
            if time.monotonic() >= deadline:
                raise RuntimeError("Capture service did not become ready in 10 seconds.")
            time.sleep(0.1)
        diagnostics = output / "diagnostics"
        diagnostics.mkdir()
        run(["lpadmin", "-p", QUEUE, "-v", CAPTURE_URI])
        run(["cupsenable", QUEUE])
        if device_uri() != CAPTURE_URI:
            raise RuntimeError("Loopback redirect did not take effect.")

        print("Registered Epson queue now points only to loopback.", flush=True)
        print("Submit exactly one Epson Print Layout job.", flush=True)
        seen: set[int] = set()
        timeline: list[dict[str, object]] = []

        def sample_processes() -> None:
            _, matches = process_snapshot()
            now = datetime.now(timezone.utc).isoformat()
            timeline.append({"time": now, "processes": matches})
            ordered = sorted(
                matches.items(),
                key=lambda item: "rastertoescpII" not in item[1],
            )
            for pid, line in ordered:
                if pid not in seen:
                    seen.add(pid)
                    collect_pid(diagnostics, pid, line)

        deadline = time.monotonic() + args.job_timeout
        while time.monotonic() < deadline:
            sample_processes()
            new_jobs = jobs() - baseline_jobs
            if new_jobs:
                if len(new_jobs) != 1:
                    raise RuntimeError(f"Expected one new job, found {sorted(new_jobs)}")
                observed_job = next(iter(new_jobs))
                break
            time.sleep(0.05)
        if observed_job is None:
            raise RuntimeError("Timed out waiting for a Print Layout job.")

        print(f"Observing {observed_job} for {args.observe_seconds:g} seconds.", flush=True)
        deadline = time.monotonic() + args.observe_seconds
        while time.monotonic() < deadline:
            sample_processes()
            time.sleep(0.1)
        (diagnostics / "process-timeline.json").write_text(
            json.dumps(timeline, indent=2) + "\n"
        )
        write_command(
            diagnostics / "job-state.txt",
            ["lpstat", "-W", "all", "-l", "-o", QUEUE],
        )
        write_command(
            diagnostics / "cups-error-log.txt",
            ["tail", "-n", "300", "/var/log/cups/error_log"],
        )
    finally:
        run(["cupsdisable", "-r", "Safety cleanup after filter diagnostics", QUEUE], check=False)
        new_jobs = jobs() - baseline_jobs
        for job in sorted(new_jobs):
            run(["cancel", "-x", job], check=False)
        deadline = time.monotonic() + 10
        while jobs() - baseline_jobs and time.monotonic() < deadline:
            time.sleep(0.25)
        lingering = jobs() - baseline_jobs
        if lingering:
            print(
                f"Jobs still present; leaving {QUEUE} disabled on loopback: {sorted(lingering)}",
                file=sys.stderr,
            )
        else:
            run(["lpadmin", "-p", QUEUE, "-v", ORIGINAL_URI])
            if device_uri() != ORIGINAL_URI:
                raise RuntimeError("Original DNS-SD URI was not restored.")
            run(["cupsenable", QUEUE])
            restored = True
        capture.send_signal(signal.SIGINT)
        try:
            capture.wait(timeout=10)
        except subprocess.TimeoutExpired:
            capture.terminate()
            capture.wait(timeout=5)

        if diagnostics is not None:
            ended = datetime.now(timezone.utc)
            predicate = (
                '(process == "pdftopdf2") OR (process == "rastertoescpII") '
                'OR (process == "cupsd")'
            )
            write_command(
                diagnostics / "unified-log.txt",
                [
                    "/usr/bin/log",
                    "show",
                    "--start",
                    started.astimezone().strftime("%Y-%m-%d %H:%M:%S"),
                    "--end",
                    ended.astimezone().strftime("%Y-%m-%d %H:%M:%S"),
                    "--style",
                    "compact",
                    "--predicate",
                    predicate,
                ],
                timeout=30,
            )
            reports = Path("/Library/Logs/DiagnosticReports")
            for report in reports.glob("rastertoescpII-*.ips"):
                modified = datetime.fromtimestamp(report.stat().st_mtime, timezone.utc)
                if started <= modified <= ended:
                    shutil.copy2(report, diagnostics / report.name)

    if not restored:
        return 2
    print(f"Diagnostic evidence: {output}")
    print("Original Epson URI restored; queue enabled; experiment jobs absent.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
