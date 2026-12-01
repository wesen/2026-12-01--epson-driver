#!/usr/bin/env python3
"""Loopback-only AppSocket capture through mitmproxy, with no printer destination.

Each TCP connection is one transport capture, not necessarily one logical job.
EOF proves transport completion, not printer-language validity.
"""
import argparse
import asyncio
import hashlib
import json
import signal
import uuid
from datetime import datetime, timezone
from pathlib import Path

from mitmproxy.options import Options
from mitmproxy.tools.dump import DumpMaster


async def capture(reader, writer, directory, *, idle_timeout=30, max_bytes=256 * 1024 * 1024):
    capture_id = uuid.uuid4().hex
    partial = directory / (capture_id + '.partial')
    size = 0
    digest = hashlib.sha256()
    status = 'incomplete'
    error = None
    try:
        with partial.open('xb') as output:
            while True:
                chunk = await asyncio.wait_for(reader.read(65536), idle_timeout)
                if not chunk:
                    status = 'eof' if size else 'empty'
                    break
                if size + len(chunk) > max_bytes:
                    raise ValueError('capture size limit exceeded')
                output.write(chunk)
                digest.update(chunk)
                size += len(chunk)
    except (OSError, ValueError, asyncio.TimeoutError) as exc:
        error = type(exc).__name__ + ': ' + str(exc)
    finally:
        writer.close()
        await writer.wait_closed()
        final = partial
        if status == 'eof':
            final = directory / (capture_id + '.prn')
            partial.rename(final)
        metadata = {'id': capture_id, 'created_utc': datetime.now(timezone.utc).isoformat(),
                    'status': status, 'bytes': size, 'sha256': digest.hexdigest(),
                    'file': final.name, 'error': error, 'mode': 'CAPTURE_ONLY',
                    'transport': 'TCP', 'protocol': 'unknown'}
        (directory / (capture_id + '.json')).write_text(json.dumps(metadata, indent=2) + '\n')


async def serve(directory, port):
    # Every run gets a fresh directory, so prior evidence is never overwritten.
    directory.mkdir(parents=True, exist_ok=False)
    pending = set()

    def connected(reader, writer):
        task = asyncio.create_task(capture(reader, writer, directory))
        pending.add(task)
        task.add_done_callback(pending.discard)

    sink = await asyncio.start_server(connected, '127.0.0.1', 0)
    sink_port = sink.sockets[0].getsockname()[1]
    options = Options(listen_host='127.0.0.1', listen_port=port,
                      mode=[f'reverse:tcp://127.0.0.1:{sink_port}'],
                      confdir=str(directory / 'mitmproxy-config'))
    proxy = DumpMaster(options)
    proxy.options.update(save_stream_file=str(directory / 'transport.flows'))
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, proxy.shutdown)
    (directory / 'session.json').write_text(json.dumps({
        'mode': 'CAPTURE_ONLY', 'listen': f'127.0.0.1:{port}',
        'sink': f'127.0.0.1:{sink_port}', 'physical_destination': None,
    }, indent=2) + '\n')
    try:
        await proxy.run()
    finally:
        sink.close()
        await sink.wait_closed()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True, help='New run directory (must not exist)')
    parser.add_argument('--port', type=int, default=19100)
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error('port must be in 1024..65535')
    asyncio.run(serve(args.output.resolve(), args.port))


if __name__ == '__main__':
    main()
