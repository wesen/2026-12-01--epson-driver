"""Compare portable grayscale to the saved Epson packed-color observations."""
import json
from pathlib import Path

from PIL import Image, ImageOps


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
