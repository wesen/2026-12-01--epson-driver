"""Answers from LittleCMS (inside Pillow), as JSON, to compare the TypeScript color code with.

  python -I reference.py PROFILE... > answers.json
"""
import io
import json
import random
import sys

from PIL import Image, ImageCms

NO_OPTIMIZE, NO_CACHE, BPC, SOFT, GAMUT = 0x0100, 0x0040, 0x2000, 0x4000, 0x1000
rng = random.Random(5)
colors = [(r, g, b) for r in (0, 64, 128, 192, 255) for g in (0, 64, 128, 192, 255) for b in (0, 64, 128, 192, 255)]
colors += [(i, i, i) for i in range(0, 256, 5)] + [tuple(rng.randrange(256) for _ in range(3)) for _ in range(800)]
picture = Image.new('RGB', (len(colors), 1))
picture.putdata(colors)
srgb = ImageCms.createProfile('sRGB')
out = {'colors': colors, 'answers': []}


def run(transform):
    return list(ImageCms.applyTransform(picture, transform).getdata())


for path in sys.argv[1:]:
    paper = ImageCms.getOpenProfile(path)
    for intent, name in ((1, 'rel'), (0, 'per')):
        for bpc in (False, True):
            flags = NO_OPTIMIZE | NO_CACHE | (BPC if bpc else 0)
            device = run(ImageCms.buildTransform(srgb, paper, 'RGB', 'RGB', intent, flags))
            proof = run(ImageCms.buildProofTransform(srgb, srgb, paper, 'RGB', 'RGB', intent, 3, flags | SOFT))
            item = {'path': path, 'intent': name, 'bpc': bpc, 'device': device, 'proof': proof}
            if name == 'rel' and not bpc:
                marked = run(ImageCms.buildProofTransform(srgb, srgb, paper, 'RGB', 'RGB', intent, 1, flags | SOFT | GAMUT))
                plain = run(ImageCms.buildProofTransform(srgb, srgb, paper, 'RGB', 'RGB', intent, 1, flags | SOFT))
                item['outside'] = [a != b for a, b in zip(marked, plain)]
            out['answers'].append(item)
json.dump(out, sys.stdout)
