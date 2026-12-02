# ESC/P-R2 capture container

This container builds Epson's pinned Linux filter in Docker. Its intended output is a mounted artifact file for
offline decoding; it does not configure CUPS, discover printers, or provide
network access to the ET-8550.

Build it with:

```sh
docker build --tag epson-escpr2-capture:local containers/escpr2-capture
```

`scripts/22-capture-linux-escpr2.sh` compiles the submodule inside the
container and writes a deterministic ESC/P-R2 stream to `artifacts/`. It
always passes `--network none`; the container has no route to the ET-8550.
The capture script finds `docker` on PATH (or uses `EPS_DOCKER`) and stages
all bundled Epson architecture archives for `configure` to select. The
ARM64 container has been exercised; x86-64 Linux is not yet verified. Native
IPP submission is available through `tools/epson_submit.py` or `tools/epson_native.py`
with an explicit printer URI and an installed `ipptool`.
