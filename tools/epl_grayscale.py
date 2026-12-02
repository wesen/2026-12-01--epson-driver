"""Portable implementation of Epson NativeEngine's packed-RGB grayscale math."""
from __future__ import annotations

from PIL import Image, ImageMath


def grayscale_rgb(image: Image.Image) -> Image.Image:
    """Return L pixels using floor((30*R + 59*G + 11*B)/100).

    This implements the recovered pixel arithmetic, not all of Print Layout's
    image decode, color management, preview, or printing pipeline.
    """
    red, green, blue = image.convert('RGB').split()
    gray = ImageMath.lambda_eval(lambda value: (value['r'] * 30 + value['g'] * 59 + value['b'] * 11) / 100,
                                 r=red, g=green, b=blue)
    return gray.convert('L')
