"""Safety and completion semantics for the native loopback capture harness."""

from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/24-capture-vendor-escpr.sh"


def test_vendor_capture_queue_is_loopback_only_and_waits_for_eof():
    source = SCRIPT.read_text()
    assert 'URI="socket://127.0.0.1:$PORT/?waiteof=true"' in source
    assert 'files=("$TRANSPORT"/*.prn(N)) || files=()' in source
    assert 'WAIT_SECONDS=${WAIT_SECONDS:-20}' in source
    assert 'DIAGNOSTIC_SAMPLE=${DIAGNOSTIC_SAMPLE:-0}' in source
    assert 'PRIVILEGED_SAMPLE=${PRIVILEGED_SAMPLE:-0}' in source
    assert 'sudo -n sample "$pid" 1 1' in source
    assert 'process-snapshot.txt' in source
    assert "'/ET8550_ESCPR_Capture_Probe/ {print $1}'" in source
    assert 'physical_destination' in source
    assert 'lpadmin -x "$QUEUE"' in source
