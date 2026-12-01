# ESC/P-R2 capture container

This container builds Epson's pinned ARM64 Linux filter on the local Apple
Silicon Docker engine. Its intended output is a mounted artifact file for
offline decoding; it does not configure CUPS, discover printers, or provide
network access to the ET-8550.

Build it with:

```sh
docker build --tag epson-escpr2-capture:local containers/escpr2-capture
```

`scripts/22-capture-linux-escpr2.sh` compiles the submodule inside the
container and writes a deterministic ESC/P-R2 stream to `artifacts/`. It
always passes `--network none`; the container has no route to the ET-8550.
