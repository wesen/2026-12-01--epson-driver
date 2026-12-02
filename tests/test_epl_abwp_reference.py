"""Regression against a held-out local Epson Advanced B&W oracle sample."""
import hashlib
import random
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from epl_abwp import DEFAULT_RGB_LUT, default_abwp_rgb


def test_default_lookup_and_held_out_colors_match_observed_oracle():
    assert hashlib.sha256(DEFAULT_RGB_LUT).hexdigest() == '259cd3cf11cb96c8de4c267be1d0a42961b31fc5de5718727555edfecb3ed729'
    packed = random.Random(8675309).sample(range(1 << 24), 2048)
    image = Image.new('RGB', (len(packed), 1))
    image.putdata([(value >> 16, (value >> 8) & 255, value & 255) for value in packed])
    assert hashlib.sha256(default_abwp_rgb(image).tobytes()).hexdigest() == '20f76649c4919a063ea23b1010564183bcc22291b76329b160a5d702845a4e37'
