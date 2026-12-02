"""Safety-boundary checks for the dynamic PIC lifecycle probe."""

from __future__ import annotations

from pathlib import Path


ROOT = Path(__file__).parents[1]
SOURCE = (ROOT / "tools/picctl.c").read_text()
RUNNER = (
    ROOT
    / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup"
    / "scripts/33-probe-pic-instance.sh"
).read_text()


def test_picctl_is_limited_to_instance_lifecycle_symbols():
    assert 'dlsym(framework, "PIC_CreateInstance")' in SOURCE
    assert 'dlsym(framework, "PIC_DisposeInstance")' in SOURCE
    for forbidden in (
        "PIC_PrinterSpecifies",
        "PIC_SetData",
        "PIC_SetToDriver",
        "PIC_SetPrintSessionData",
        "cups",
        "socket",
        "connect(",
    ):
        assert forbidden not in SOURCE


def test_picctl_runner_builds_outside_repository_and_cleans_up():
    assert "mktemp -d" in RUNNER
    assert "rm -rf" in RUNNER
    assert "xcrun clang -arch arm64" in RUNNER
    assert '"$WORKDIR/picctl"' in RUNNER
