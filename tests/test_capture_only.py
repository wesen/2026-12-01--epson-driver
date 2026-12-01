"""Exercise the actual mitmproxy process and verify preserved payloads/flows."""
import hashlib
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time

from mitmproxy.io import FlowReader

ROOT = Path(__file__).resolve().parents[1]


def test_capture_through_proxy(tmp_path):
    with socket.socket() as reservation:
        reservation.bind(('127.0.0.1', 0))
        port = reservation.getsockname()[1]
    out = tmp_path / 'capture'
    with (tmp_path / 'process.txt').open('w+') as log:
        proc = subprocess.Popen([sys.executable, str(ROOT / 'tools/capture_only.py'),
                                 '--output', str(out), '--port', str(port)], stdout=log, stderr=log)
        payloads = [b'EPSON-LAB-SYNTHETIC\x00\x1b\xff' + bytes(range(256)) * 100,
                    b'SECOND-CONNECTION\x00\x03\x04']
        try:
            deadline = time.monotonic() + 15
            while True:
                try:
                    client = socket.create_connection(('127.0.0.1', port), timeout=1)
                    break
                except OSError:
                    if proc.poll() is not None or time.monotonic() > deadline:
                        log.seek(0)
                        raise AssertionError(log.read())
                    time.sleep(.05)
            # First connection carries data: no readiness connection masquerades as a job.
            for i, payload in enumerate(payloads):
                if i:
                    client = socket.create_connection(('127.0.0.1', port), timeout=2)
                with client:
                    client.sendall(payload)
                    client.shutdown(socket.SHUT_WR)
                    assert client.recv(1) == b''
            deadline = time.monotonic() + 5
            while len(list(out.glob('*.prn'))) < 2 and time.monotonic() < deadline:
                time.sleep(.05)
            files = list(out.glob('*.prn'))
            assert sorted(p.read_bytes() for p in files) == sorted(payloads)
            for file in files:
                meta = json.loads(file.with_suffix('.json').read_text())
                assert meta['status'] == 'eof'
                assert meta['bytes'] == len(file.read_bytes())
                assert meta['sha256'] == hashlib.sha256(file.read_bytes()).hexdigest()
            session = json.loads((out / 'session.json').read_text())
            assert session['physical_destination'] is None
            assert session['sink'].startswith('127.0.0.1:')
        finally:
            proc.send_signal(signal.SIGTERM)
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        assert proc.returncode == 0
    with (out / 'transport.flows').open('rb') as stream:
        flows = list(FlowReader(stream).stream())
    reconstructed = [b''.join(m.content for m in f.messages if m.from_client) for f in flows]
    assert sorted(reconstructed) == sorted(payloads)


def test_existing_output_refused(tmp_path):
    p = subprocess.run([sys.executable, str(ROOT / 'tools/capture_only.py'), '--output', str(tmp_path)], capture_output=True)
    assert p.returncode != 0
    assert b'FileExistsError' in p.stderr
