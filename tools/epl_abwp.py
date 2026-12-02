"""Observed default Advanced B&W lookup, derived from local Epson samples."""
from PIL import Image

from epl_grayscale import grayscale_rgb

# GetAppliedABWPColor, default values, ET-8550 queue; not a printer profile.
DEFAULT_RGB_LUT = bytes.fromhex(
    "0000000000000202020202020404040404040606060606060808080808080a0a0a0a0a0a0b0b0b0d0d0d0d0d0d0f0f0f"
    "1010101010101212121313131313131414141616161616161717171919191a1a1a1a1a1a1b1b1b1d1d1d1e1e1e1e1e1e"
    "1f1f1f2121212222222323232323232424242626262727272828272828282929292b2b2b2c2c2c2d2d2d2d2d2d2e2e2e"
    "2f2f2f3131313232323333333434343434343535353636363838383939393a3a3a3b3b3b3c3c3b3c3c3c3d3d3d3e3e3e"
    "3f3f3f4141414242424343434444444545454646464646464747474848484949494a4a4a4b4b4b4c4c4c4e4e4e4f4f4f"
    "5050505151515252525353535454545555555656565757565757575858585959595a5a5a5b5b5b5c5c5c5d5d5d5e5e5e"
    "5f5f5f6060606161616262626363636464646565656666666767676868686969696a6a6a6b6b6b6c6c6c6d6d6d6e6e6e"
    "6f6f6f7070707171717272727373737474747575757676767877777979797a7a7a7b7b7b7c7c7c7d7d7d7e7e7e7f7f7f"
    "8080808181818282828383838383838484848585858686868787878888888989898a8a8a8c8c8c8d8d8d8e8e8e8f8f8f"
    "9090909191919292929292929393939494949595959696969897979999999a9a9a9b9b9b9c9c9c9d9d9d9d9d9d9e9e9e"
    "9f9f9fa0a0a0a1a1a1a3a3a3a4a4a4a5a5a5a6a6a6a6a6a6a7a7a7a8a8a8a9a9a9aaaaaaacacacadadadaeaeaeafafaf"
    "afafafb0b0b0b1b1b1b2b2b2b4b4b4b5b5b5b6b6b6b7b7b7b7b7b7b8b8b8b9b9b9bbbbbbbcbcbcbdbdbdbebebebebebe"
    "bfbfbfc0c0c0c2c2c2c3c3c3c4c4c4c4c4c4c5c5c5c6c6c6c7c7c7c9c9c9cacacacbcbcbcbcbcbcccccccdcdcdcfcfcf"
    "d0d0d0d1d1d1d1d1d1d2d2d2d3d3d3d5d5d5d6d6d6d6d6d6d7d7d7d8d8d8dadadadbdbdbdcdcdcdcdcdcdddddddedede"
    "e0e0e0e1e1e1e1e1e1e2e2e2e3e3e3e5e5e5e6e6e6e7e7e7e7e7e7e8e8e8eaeaeaebebebececececececedededefefef"
    "f0f0f0f1f1f1f1f1f1f2f2f2f4f4f4f5f5f5f5f5f5f6f6f6f7f7f7f9f9f9fafafafafafafbfbfbfdfdfdfefefeffffff"
)


def default_abwp_rgb(image: Image.Image) -> Image.Image:
    """Apply the observed 8-bit grayscale-indexed RGB lookup."""
    gray = grayscale_rgb(image)
    channels = [gray.point(list(DEFAULT_RGB_LUT[i::3])) for i in range(3)]
    return Image.merge("RGB", channels)
