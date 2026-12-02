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


def test_picctl_is_limited_to_lifecycle_and_explicit_resolution_symbols():
    assert 'dlsym(framework, "PIC_CreateInstance")' in SOURCE
    assert 'dlsym(framework, "PIC_DisposeInstance")' in SOURCE
    assert 'dlsym(framework, "PIC_PrinterSpecifies")' in SOURCE
    for forbidden in (
        "PIC_SetData",
        "PIC_SetToDriver",
        "PIC_SetPrintSessionData",
        "cups",
        "socket",
        "connect(",
    ):
        assert forbidden not in SOURCE


def test_picctl_propagates_a_failed_resolution_as_a_nonzero_exit():
    assert "return create_status == 0 && (!specify || specify_status == 0) ? 0 : 1;" in SOURCE


def test_picctl_uses_the_native_engine_pic_internal_version():
    assert "#define EPSON_PRINT_LAYOUT_PIC_INTERNAL_VERSION 0xA28L" in SOURCE
    assert "create_instance(&instance, EPSON_PRINT_LAYOUT_PIC_INTERNAL_VERSION)" in SOURCE


def test_picctl_has_an_explicit_pic3_direct_resolution_mode():
    assert '#define DEFAULT_PIC3 \\' in SOURCE
    assert 'strcmp(argv[1], "pic3")' in SOURCE
    assert "framework_path = DEFAULT_PIC3;" in SOURCE


def test_picctl_runner_builds_outside_repository_and_cleans_up():
    assert "mktemp -d" in RUNNER
    assert "rm -rf" in RUNNER
    assert "xcrun clang -arch arm64" in RUNNER
    assert '"$WORKDIR/picctl"' in RUNNER
