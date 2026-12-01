# Capture-only TCP laboratory

Bootstrap with `git submodule update --init --recursive` and `UV_CACHE_DIR=artifacts/uv-cache uv sync --locked --python /opt/homebrew/bin/python3.12` on this host. Other machines need Python 3.12 installed at an appropriate path.

```sh
.venv/bin/python tools/capture_only.py --output artifacts/captures/run-001
```

Architecture: AppSocket client → 127.0.0.1:19100 mitmproxy → dynamically allocated loopback sink → files. There is no configurable upstream printer address. This is the plan's TCP fallback, not an IPP virtual printer. It does not emulate printer capabilities or printer job status.

Each connection produces a UUID-named file plus metadata with size, SHA256, and EOF/error status. Partial, timed-out, or oversized data stays `.partial`; only nonempty streams ending at EOF become `.prn`. EOF does not establish that a printer-language document is complete or valid. The saved `transport.flows` supports independent reconstruction. Restart with a new output directory to preserve evidence. Stop with Ctrl-C; allow active streams to close or time out.

A dedicated native-driver queue can target `socket://127.0.0.1:19100/?waiteof=true`. Preserve the production queue. Verify the queue URI immediately before any submission. Current tests use synthetic bytes only.

```sh
.venv/bin/python -m pytest tests -q
PYTHONPATH=upstream/escpr2-tools .venv/bin/python -m pytest upstream/escpr2-tools/tests -q
```

Tests require loopback socket permissions. No certificate is installed into a trust store. Mitmproxy's generated local configuration is kept under the ignored run directory.

## Upstream references

- escpr2-tools: b93bf6a070e3f8030c95334f666981f3d000abeb, GPL-3.0-or-later. Its proxy modifies and forwards documents; it is not our capture server. Its seven tests passed with the locked environment.
- Gutenprint: ef2690a47e495c48bf6b61843d262f7e10f348e3, tag msg-20250719. Source reference only; not built or installed. `src/testpattern/printraw.c` implements five-channel raw TIFF input; this does not prove a calibrated six-channel ET-8550 implementation.

Gitlinks pin revisions; do not update them implicitly during experiments.

## Host experiment status

`ET8550_Research` exists and is currently paused. Raw transport job 2909 succeeded byte-for-byte; native CLI and Preview PDF jobs stalled and were canceled. No native stream has been captured yet. The default printer was restored to Brother_HL_L2460DW after Preview changed it.

Ticket scripts 04–06 retain queue creation, verified-destination PDF submission, and sentinel verification. The system PDF fixture is gzip-compressed despite its name; script 05 now decompresses it before submission. Start a new capture run before deliberately resuming the research queue with `cupsenable ET8550_Research`.

Ticket script 09 wraps the manual Epson Print Layout registered-queue experiment. It refuses an unexpected production URI or preexisting jobs, redirects to loopback, and restores the physical URI only after newly created jobs have been purged. If a job will not disappear, it deliberately leaves the queue disabled on loopback for operator recovery.
