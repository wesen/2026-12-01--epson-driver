import sys
from pathlib import Path

import pytest
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import escpr_image
from escpr_photo_rect import blocks, mark
from escprctl import QUALITY_HEADER


def block(rows, width, x, y, picture=b'packed \x1bd picture'):
    body = bytes([rows]) + b''.join(v.to_bytes(2, 'big') for v in (width, x, y)) + b'\x01' + bytes(10) + picture
    return b'\x1bd' + len(body).to_bytes(4, 'little') + b'bsnd' + body


def job(*parts):
    return b'header' + QUALITY_HEADER + bytes(9) + b''.join(parts) + b'\x1bj\x00\x00\x00\x00endj'


def rect_of(data, n):
    body = list(blocks(data))[n][0]
    return data[body + 8], tuple(int.from_bytes(data[body + i:body + i + 2], 'big') for i in (9, 11, 13, 15))


def test_marks_the_part_of_the_photo_in_each_block():
    data = job(block(16, 100, 0, 0), block(16, 100, 0, 16), block(16, 100, 0, 32))
    out = mark(data, (10, 5, 50, 30))
    assert [rect_of(out, n) for n in range(3)] == [(1, (10, 5, 50, 11)), (1, (10, 0, 50, 16)), (1, (10, 0, 50, 3))]
    assert len(out) == len(data)


def test_changes_only_the_flag_and_rectangle():
    data = job(block(16, 100, 0, 0), block(16, 100, 0, 64))
    out = mark(data, (0, 0, 100, 16))
    body = list(blocks(data))[0][0]
    assert all(body + 8 <= i < body + 17 for i in range(len(data)) if data[i] != out[i])
    assert rect_of(out, 1) == (0, (0, 0, 0, 0))


def test_a_photo_outside_every_block_or_marked_twice_is_refused():
    data = job(block(16, 100, 0, 0))
    with pytest.raises(ValueError, match='no picture block'):
        mark(data, (0, 50, 10, 10))
    with pytest.raises(ValueError, match='already'):
        mark(mark(data, (0, 0, 10, 10)), (0, 0, 10, 10))


def test_white_rows_of_the_photo_get_one_almost_white_pixel(tmp_path):
    Image.new('RGB', (4, 4), 'white').save(tmp_path / 'w.png')
    for keep, count in ((False, 0), (True, 4)):
        result = escpr_image.render_filter_input(tmp_path / 'w.png', tmp_path / 'o.rgb', 8, 4, keep_white_rows=keep)
        raw = (tmp_path / 'o.rgb').read_bytes()[2:]
        pixels = [raw[i:i + 3] for i in range(0, len(raw), 3)]
        assert result['photo_rect'] == [2, 0, 4, 4]
        assert pixels.count(b'\xfe\xfe\xfe') == count and set(pixels) <= {b'\xff' * 3, b'\xfe' * 3}
        assert all(pixels[8 * y + 2] == (b'\xfe' * 3 if keep else b'\xff' * 3) for y in range(4))
