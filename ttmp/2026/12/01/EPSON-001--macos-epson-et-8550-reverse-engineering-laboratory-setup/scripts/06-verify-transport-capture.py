#!/usr/bin/env python3
"""Verify that a capture and mitmproxy flow preserve the known raw sentinel."""
import argparse
import hashlib
import json
from pathlib import Path
from mitmproxy.io import FlowReader

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('run', type=Path)
args = parser.parse_args()
expected = b'ET8550-LAB-TRANSPORT-ONLY-SENTINEL\n'
with (args.run / 'transport.flows').open('rb') as f:
    payloads = [b''.join(m.content for m in flow.messages if m.from_client) for flow in FlowReader(f).stream()]
files = list(args.run.glob('*.prn'))
assert payloads == [expected], 'Expected exactly one sentinel flow'
assert len(files) == 1 and files[0].read_bytes() == expected, 'Capture differs from sentinel'
print(json.dumps({'bytes': len(expected), 'sha256': hashlib.sha256(expected).hexdigest(), 'exact_match': True}, indent=2))
