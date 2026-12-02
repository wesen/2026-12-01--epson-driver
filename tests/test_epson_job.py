import json
import shutil
import struct
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from epson_job import operate


def test_invalid_uri_and_existing_evidence_are_rejected(tmp_path):
    for uri in ('http://printer/jobs/1', 'ipp://user:pw@printer/jobs/1', 'ipp://printer/', 'ipp://printer/jobs/1?x=1'):
        with pytest.raises(ValueError):
            operate(uri, tmp_path / 'out')
    evidence = tmp_path / 'existing'
    evidence.mkdir()
    with pytest.raises(FileExistsError):
        operate('ipp://printer/jobs/1', evidence)


@pytest.mark.skipif(shutil.which('ipptool') is None, reason='ipptool not installed')
def test_real_ipptool_cancels_only_specified_job_and_reads_state(tmp_path):
    requests = []
    def attribute(tag, name, value):
        name = name.encode()
        return bytes([tag]) + struct.pack('>H', len(name)) + name + struct.pack('>H', len(value)) + value
    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        def do_POST(self):
            body = self.rfile.read(int(self.headers['Content-Length']))
            requests.append(body)
            response = body[:2] + b'\x00\x00' + body[4:8] + b'\x01'
            response += attribute(0x47, 'attributes-charset', b'utf-8')
            response += attribute(0x48, 'attributes-natural-language', b'en')
            if struct.unpack('>H', body[2:4])[0] == 9:
                response += b'\x02' + attribute(0x23, 'job-state', struct.pack('>I', 7))
                response += attribute(0x44, 'job-state-reasons', b'job-canceled-by-user')
                response += attribute(0x21, 'job-impressions-completed', struct.pack('>I', 0))
            response += b'\x03'
            self.send_response(200)
            self.send_header('Content-Type', 'application/ipp')
            self.send_header('Content-Length', str(len(response)))
            self.end_headers()
            self.wfile.write(response)
        def log_message(self, *args):
            pass
    server = HTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        uri = f'ipp://127.0.0.1:{server.server_port}/jobs/42'
        result = operate(uri, tmp_path / 'out', cancel=True)
    finally:
        server.shutdown()
        thread.join()
        server.server_close()
    assert [struct.unpack('>H', body[2:4])[0] for body in requests] == [8, 9]
    assert all(uri.encode() in body for body in requests)
    assert result['state'] == 'canceled'
    assert result['job_state_reasons'] == 'job-canceled-by-user'
    assert result['job_impressions_completed'] == '0'
    assert json.loads((tmp_path / 'out/job-operation.json').read_text()) == result


@pytest.mark.skipif(shutil.which('ipptool') is None, reason='ipptool not installed')
def test_list_active_jobs_preserves_distinct_ipp_groups(tmp_path):
    from epson_job import list_active_jobs
    requests = []
    def attribute(tag, name, value):
        name = name.encode()
        return bytes([tag]) + struct.pack('>H', len(name)) + name + struct.pack('>H', len(value)) + value
    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        def do_POST(self):
            body = self.rfile.read(int(self.headers['Content-Length']))
            requests.append(body)
            response = body[:2] + b'\x00\x00' + body[4:8] + b'\x01'
            response += attribute(0x47, 'attributes-charset', b'utf-8')
            response += attribute(0x48, 'attributes-natural-language', b'en')
            for job_id in (42, 43):
                response += b'\x02' + attribute(0x21, 'job-id', struct.pack('>I', job_id))
                response += attribute(0x45, 'job-uri', f'ipp://127.0.0.1/jobs/{job_id}'.encode())
                response += attribute(0x23, 'job-state', struct.pack('>I', 5))
            response += b'\x03'
            self.send_response(200)
            self.send_header('Content-Type', 'application/ipp')
            self.send_header('Content-Length', str(len(response)))
            self.end_headers()
            self.wfile.write(response)
        def log_message(self, *args):
            pass
    server = HTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        result = list_active_jobs(f'ipp://127.0.0.1:{server.server_port}/ipp/print', tmp_path / 'list')
    finally:
        server.shutdown()
        thread.join()
        server.server_close()
    assert struct.unpack('>H', requests[0][2:4])[0] == 10
    assert [job['job-id'] for job in result['jobs']] == [42, 43]
    assert [job['job-uri'] for job in result['jobs']] == ['ipp://127.0.0.1/jobs/42', 'ipp://127.0.0.1/jobs/43']
