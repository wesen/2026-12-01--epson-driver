#!/usr/bin/env python3
"""Mark where the photo is in each block of picture data (d-bsnd).

Epson's Mac driver does this for Highlight Point Shift "On". Each block has an
18-byte header: rows (1 byte), width (2), x (2), y (2), packing (1), photo flag (1),
then the photo's rectangle inside the block: x, y, width, height (2 each), and 1 more.
The packed picture is not changed. This never prints.
"""
from __future__ import annotations

from escprctl import QUALITY_HEADER

HEADER = 18


def blocks(data: bytes):
    """(position of the block's header, rows, width, x, y) for every picture block, in order."""
    at = data.find(QUALITY_HEADER)
    if at < 0:
        raise ValueError('job has no q-setq command')
    while at < len(data) and data[at] == 0x1b and data[at + 6:at + 10].isalnum():
        size = int.from_bytes(data[at + 2:at + 6], 'little')
        if at + 10 + size > len(data):
            raise ValueError('a command runs past the end of the job')
        if data[at + 1:at + 2] == b'd' and data[at + 6:at + 10] == b'bsnd':
            if size < HEADER:
                raise ValueError('a picture block is too short')
            body = at + 10
            yield body, data[body], *(int.from_bytes(data[body + i:body + i + 2], 'big') for i in (1, 3, 5))
        at += 10 + size


def mark(data: bytes, rect: tuple[int, int, int, int]) -> bytes:
    """Write the photo's rectangle (left, top, width, height on the page) into each block it touches."""
    left, top, width, height = rect
    if min(width, height) < 1 or min(left, top) < 0:
        raise ValueError('the photo rectangle is empty or starts outside the page')
    out, found = bytearray(data), 0
    for body, rows, block_width, x, y in blocks(data):
        if any(data[body + 8:body + 17]):
            raise ValueError('this job already marks a photo')
        x0, x1 = max(left, x), min(left + width, x + block_width)
        y0, y1 = max(top, y), min(top + height, y + rows)
        if x0 >= x1 or y0 >= y1:
            continue
        found += 1
        fields = (x0 - x, y0 - y, x1 - x0, y1 - y0)
        out[body + 8:body + 17] = b'\x01' + b''.join(v.to_bytes(2, 'big') for v in fields)
    if not found:
        raise ValueError('the photo touches no picture block')
    return bytes(out)
