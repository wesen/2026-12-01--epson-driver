"""Compare portable grayscale to the saved Epson packed-color observations."""
import json
import hashlib
import random
import sys
from pathlib import Path

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from epl_grayscale import grayscale_rgb


def test_reference_samples_reveal_current_grayscale_difference():
    fixture = json.loads((Path(__file__).parent / "fixtures/epl-grayscale-samples.json").read_text())
    errors = {}
    for sample in fixture["samples"]:
        rgb = bytes.fromhex(sample["rgb"])
        actual = ImageOps.grayscale(Image.new("RGB", (1, 1), tuple(rgb))).getpixel((0, 0))
        errors[sample["rgb"]] = actual - sample["gray"]
    assert errors["0000FF"] == 1
    assert errors["123456"] == 1
    assert max(abs(value) for value in errors.values()) == 1


def test_portable_transform_matches_recorded_oracle_samples():
    fixture = json.loads((Path(__file__).parent / 'fixtures/epl-grayscale-samples.json').read_text())
    colors = [tuple(bytes.fromhex(sample['rgb'])) for sample in fixture['samples']]
    image = Image.new('RGB', (len(colors), 1))
    image.putdata(colors)
    assert list(grayscale_rgb(image).getdata()) == [sample['gray'] for sample in fixture['samples']]


def test_portable_transform_matches_two_held_out_oracle_digests():
    # Digests are from script 49's actual NativeEngine replies, not recomputed
    # from the portable formula. They cover 4,096 deterministic RGB values.
    cases = [(8675309, '5deb5a3797f33c5b28168a5260cf1cc76c42a494032db007c800a9c82c1b59df'),
             (314159, '3481edde16e0014618a3b4dd3be7664ff2edae2a59b4871008aab763af1060c9')]
    for seed, expected in cases:
        packed = random.Random(seed).sample(range(1 << 24), 2048)
        image = Image.new('RGB', (len(packed), 1))
        image.putdata([(value >> 16, (value >> 8) & 255, value & 255) for value in packed])
        assert hashlib.sha256(grayscale_rgb(image).tobytes()).hexdigest() == expected
