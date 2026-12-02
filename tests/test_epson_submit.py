import json
from pathlib import Path
import subprocess
import sys
import shutil
import struct
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from epson_submit import send


def fake_ipptool(tmp_path, monkeypatch, *, failure=""):
    log = tmp_path / "calls.jsonl"
    binary = tmp_path / "ipptool"
    binary.write_text(
        f"#!{sys.executable}\n"
        "import json, os, sys\n"
        "with open(os.environ['FAKE_IPP_LOG'], 'a') as f: f.write(json.dumps(sys.argv[1:]) + '\\n')\n"
        "sys.exit(1 if os.environ.get('FAKE_IPP_FAILURE', '') in sys.argv[-1] and os.environ.get('FAKE_IPP_FAILURE') else 0)\n"
    )
    binary.chmod(0o755)
    monkeypatch.setenv("FAKE_IPP_LOG", str(log))
    monkeypatch.setenv("FAKE_IPP_FAILURE", failure)
    return binary, log


def test_validate_then_submit_only_when_requested(tmp_path, monkeypatch):
    ipptool, log = fake_ipptool(tmp_path, monkeypatch)
    stream = tmp_path / "job.escpr"
    stream.write_bytes(b"native stream")
    uri = "ipp://printer.example:631/ipp/print"
    receipt = send(stream, tmp_path / "validate", uri, ipptool=str(ipptool))
    calls = [json.loads(line) for line in log.read_text().splitlines()]
    assert len(calls) == 1 and "-f" not in calls[0]
    assert calls[0][-2:] == [uri, str(ROOT / "tools/ipp-tests/validate-escpr.test")]
    assert receipt["submission"] == "not attempted"
    assert "stream not checked" in receipt["validation"]
    receipt = send(stream, tmp_path / "print", uri, submit=True, ipptool=str(ipptool))
    calls = [json.loads(line) for line in log.read_text().splitlines()]
    assert len(calls) == 3 and "-f" not in calls[1]
    assert calls[2][calls[2].index("-f") + 1] == str(stream)
    assert calls[2][-1].endswith("print-escpr.test")
    assert "physical output unverified" in receipt["submission"]


@pytest.mark.parametrize("failure,expected_calls,field", [
    ("validate-escpr.test", 1, "validation"),
    ("print-escpr.test", 2, "submission"),
])
def test_failure_preserves_receipt_and_does_not_retry(tmp_path, monkeypatch, failure, expected_calls, field):
    ipptool, log = fake_ipptool(tmp_path, monkeypatch, failure=failure)
    stream = tmp_path / "job.escpr"
    stream.write_bytes(b"data")
    evidence = tmp_path / "evidence"
    with pytest.raises(subprocess.CalledProcessError):
        send(stream, evidence, "ipps://printer.local/ipp/print", submit=True, ipptool=str(ipptool))
    assert len(log.read_text().splitlines()) == expected_calls
    assert "failed" in json.loads((evidence / "submission.json").read_text())[field]


def test_rejects_empty_stream_and_bad_uri_before_invoking_ipp(tmp_path):
    stream = tmp_path / "empty"
    stream.touch()
    with pytest.raises(ValueError, match="nonempty"):
        send(stream, tmp_path / "out", "ipp://printer.local/ipp/print")
    stream.write_bytes(b"data")
    with pytest.raises(ValueError, match="printer URI"):
        send(stream, tmp_path / "out", "http://printer.local/ipp/print")
    with pytest.raises(ValueError, match="unsupported IPP media"):
        send(stream, tmp_path / "out", "ipp://printer.local/ipp/print", media="invented-size")
    assert not (tmp_path / "out").exists()


def test_existing_evidence_is_not_overwritten_or_retried(tmp_path, monkeypatch):
    ipptool, log = fake_ipptool(tmp_path, monkeypatch)
    stream = tmp_path / "job.escpr"
    stream.write_bytes(b"data")
    evidence = tmp_path / "previous"
    evidence.mkdir()
    receipt = evidence / "submission.json"
    receipt.write_text('{"submission":"outcome unknown"}\n')
    with pytest.raises(FileExistsError):
        send(stream, evidence, "ipp://printer.local/ipp/print", submit=True, ipptool=str(ipptool))
    assert receipt.read_text() == '{"submission":"outcome unknown"}\n'
    assert not log.exists()


def test_failed_print_preserves_reported_job_identity(tmp_path):
    binary = tmp_path / 'ipptool'
    binary.write_text(f'''#!{sys.executable}
import sys
if sys.argv[-1].endswith('print-escpr.test'):
    print('        job-uri (uri) = ipp://printer.local/jobs/3')
    print('        job-id (integer) = 3')
    sys.exit(1)
''')
    binary.chmod(0o755)
    stream = tmp_path / 'job.escpr'
    stream.write_bytes(b'data')
    evidence = tmp_path / 'out'
    with pytest.raises(subprocess.CalledProcessError):
        send(stream, evidence, 'ipp://printer.local/ipp/print', submit=True, ipptool=str(binary))
    receipt = json.loads((evidence / 'submission.json').read_text())
    assert receipt['job_uri'] == 'ipp://printer.local/jobs/3'
    assert receipt['job_id'] == 3
    assert 'outcome unknown' in receipt['submission']


@pytest.mark.skipif(shutil.which("ipptool") is None, reason="CUPS ipptool is not installed")
def test_real_ipptool_sends_validate_then_print_to_loopback(tmp_path):
    requests = []

    def attribute(tag, name, value):
        name = name.encode()
        return bytes([tag]) + struct.pack(">H", len(name)) + name + struct.pack(">H", len(value)) + value

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            requests.append(body)
            response = body[:2] + b"\x00\x00" + body[4:8] + b"\x01"
            response += attribute(0x47, "attributes-charset", b"utf-8")
            response += attribute(0x48, "attributes-natural-language", b"en")
            response += b"\x02" + attribute(0x21, "job-id", struct.pack(">I", 7))
            response += attribute(0x45, "job-uri", b"ipp://127.0.0.1/jobs/7") + b"\x03"
            self.send_response(200)
            self.send_header("Content-Type", "application/ipp")
            self.send_header("Content-Length", str(len(response)))
            self.end_headers()
            self.wfile.write(response)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        stream = tmp_path / "job.escpr"
        payload = b"test-native-escpr-data"
        stream.write_bytes(payload)
        receipt = send(stream, tmp_path / "output", f"ipp://127.0.0.1:{server.server_port}/ipp/print", submit=True,
                       media="na_index-4x6_4x6in")
    finally:
        server.shutdown()
        worker.join()
        server.server_close()
    assert [struct.unpack(">H", body[2:4])[0] for body in requests] == [4, 2]
    assert payload not in requests[0]
    assert requests[1].endswith(payload)
    assert b"application/vnd.epson.escpr" in requests[0]
    assert b"application/vnd.epson.escpr" in requests[1]
    assert b"na_index-4x6_4x6in" in requests[0]
    assert b"na_index-4x6_4x6in" in requests[1]
    assert receipt['job_id'] == 7
    assert receipt['job_uri'] == 'ipp://127.0.0.1/jobs/7'
