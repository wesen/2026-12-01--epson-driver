import os
from pathlib import Path
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/22-capture-linux-escpr2.sh"


def test_capture_uses_configured_docker_and_tolerates_cdpath():
    artifacts = ROOT / "artifacts"
    artifacts.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=artifacts) as directory:
        path = Path(directory)
        docker = path / "docker-stub"
        log = path / "docker-args"
        docker.write_text('#!/bin/bash\nprintf "%s\\n" "$@" >> "$DOCKER_TEST_LOG"\n')
        docker.chmod(0o755)
        source = path / "input.rgb"
        source.write_bytes(b"input")
        result = subprocess.run(
            [str(SCRIPT), "--filter-input", str(source), str(path / "output"), "-25", "4", "3"],
            env={**os.environ, "EPS_DOCKER": str(docker), "EPS_DOCKER_IMAGE": "epson-test:amd64", "EPS_PAGE_SIZE": "T4X6FULL", "DOCKER_TEST_LOG": str(log), "CDPATH": "."},
            text=True, capture_output=True, check=True,
        )
        arguments = log.read_text()
        assert "--network\nnone\n" in arguments
        assert "BRIGHTNESS=-25" in arguments
        assert "epson-test:amd64" in arguments
        assert "PAGE_SIZE=T4X6FULL" in arguments
        assert "INK=COLOR" in arguments and "BYTES_PER_PIXEL=3" in arguments
        assert "WIDTH=1440" in arguments and "HEIGHT=2160" in arguments and "RESOLUTION=360" in arguments
        assert "libescpr2_*.a" in arguments
        assert (path / "output/result.txt").is_file()
        assert not result.stderr


def test_mono_capture_passes_single_byte_geometry():
    artifacts = ROOT / 'artifacts'
    artifacts.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=artifacts) as directory:
        path = Path(directory)
        docker, log, source = path / 'docker-stub', path / 'docker-args', path / 'input.gray'
        docker.write_text('#!/bin/bash\nprintf "%s\\n" "$@" >> "$DOCKER_TEST_LOG"\n')
        docker.chmod(0o755)
        source.write_bytes(b'input')
        subprocess.run([str(SCRIPT), '--filter-input', str(source), str(path / 'output')],
                       env={**os.environ, 'EPS_DOCKER': str(docker), 'EPS_INK': 'MONO', 'DOCKER_TEST_LOG': str(log)},
                       text=True, capture_output=True, check=True)
        arguments = log.read_text()
        assert 'INK=MONO' in arguments and 'BYTES_PER_PIXEL=1' in arguments
        assert 'FILTER_INPUT_NAME=filter-input.gray' in arguments
