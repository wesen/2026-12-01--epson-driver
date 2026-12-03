#!/usr/bin/env python3
"""Make reference print jobs with Epson's filter (Docker, no network) and write only their checksums.

Run from the repository root. Nothing is printed. The jobs stay in artifacts/.
"""
import hashlib, json, subprocess, sys
from pathlib import Path

ROOT = Path.cwd(); sys.path.insert(0, str(ROOT / 'tools'))
from epson_native import PAGE_SIZES                                            # noqa: E402
from epson_print import MAC_NUMBERS, NO_BW, PAPERS, SIZES, set_one_direction, set_paper_number   # noqa: E402
from escpr_abwp_full import build as add_commands                              # noqa: E402

OUT = ROOT / 'artifacts/proofsheet-go'; OUT.mkdir(parents=True, exist_ok=True)


def test_page(w, h):
    """The same page as testPage in backend/escpr/job_test.go."""
    s, out = 7, bytearray()
    def rnd():
        nonlocal s
        s = (s * 1664525 + 1013904223) & 0xffffffff
        return s >> 24
    def px():
        return bytes((0, 255, 128, rnd())[rnd() & 3] for _ in range(3))
    lengths = (1, 1, 2, 3, 4, 127, 128, 129, 130, 131, 257, 258)
    for y in range(h):
        k = y % 24
        if k == 1: row = px() * w
        elif k == 2: row = b''.join(bytes((x * 255 // w,) * 3) for x in range(w))
        elif k == 3: row = b'\xff' * 300 + bytes(rnd() for _ in range(900)) + b'\xff' * (w * 3 - 1200)
        elif k == 4: row = b'\xff' * (w * 3 - 3) + b'\0\0\0'
        elif k == 5: row = b'\0\0\1' + b'\xff' * (w * 3 - 3)
        elif k == 6: row = bytes(rnd() for _ in range(w * 3))
        elif k in (7, 8, 9):
            row, some = bytearray(), {7: lengths, 8: (1, 1, 1, 2, 3), 9: (2, 1)}[k]
            while len(row) < w * 3: row += px() * some[rnd() % len(some)]
            row = row[:w * 3]
        else: row = b'\xff' * (w * 3)
        out += row
    return bytes(out)


def main():
    todo = []
    for size, name in SIZES.items():
        w, h = (v // 2 for v in PAGE_SIZES[name][:2])
        page, dot = test_page(w, h), bytearray(b'\xff' * (w * h * 3))
        dot[w * 3 * 100 + 300:w * 3 * 100 + 306] = bytes(6)
        (OUT / f'{size}-page.rgb').write_bytes(b'\x01\x00' + page); (OUT / f'{size}-dot.rgb').write_bytes(b'\x01\x00' + dot)
        for paper, media in PAPERS.items():
            todo.append(f'{size} {paper} {w} {h} {name} {media}')
    (OUT / 'todo.txt').write_text('\n'.join(todo) + '\n')
    script = r'''
set -euo pipefail
cp -a /work/upstream/epson-inkjet-printer-escpr2 /tmp/escpr2; b=$(mktemp -d); cd $b
/tmp/escpr2/configure --disable-shared >/tmp/c.log
cp /tmp/escpr2/escprlib/lib/libescpr2_*.a /tmp/escpr2/escprlib/lib/libescpr2.la escprlib/lib/
make -C escprlib/lib all >/tmp/a.log; make -C escprlib libescpr2.la >/tmp/l.log; make -C src epson-escpr2 >/tmp/f.log
while read size paper w h name media; do
  for m in 1:page 3:dot; do
    src/epson-escpr2 "EPSON ET-8550 Series" $w $h 360 COLOR $name $media None RearPaperFeed 0 0 0 Off ${m%:*} 16 0 < /work/artifacts/proofsheet-go/$size-${m#*:}.rgb > /work/artifacts/proofsheet-go/$size-$paper-${m%:*}.escpr
  done
done < /work/artifacts/proofsheet-go/todo.txt
'''
    subprocess.run(['docker', 'run', '--rm', '--network', 'none', '--volume', f'{ROOT}:/work', 'epson-escpr2-capture:local', 'bash', '-lc', script], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def commands(data):
        """The job without its picture data."""
        mark = b'\x1b(R\x06\x00\x00ESCPR'; i = data.index(mark) + len(mark); out = bytearray(data[:i])
        while data[i] == 0x1b and data[i + 6:i + 10].isalnum():
            n = 10 + int.from_bytes(data[i + 2:i + 6], 'little')
            if data[i + 1:i + 2] != b'd': out += data[i:i + n]
            i += n
        return bytes(out + data[i:])
    sha = lambda d: hashlib.sha256(d).hexdigest()
    sliders = {'gamma': 160, 'brightness': -7, 'contrast': 10, 'shadow': 25, 'highlight': -25, 'density': -50, 'circle_x': 20, 'circle_y': -75, 'highlight_point': 2}
    filter_jobs, tool_jobs = {}, {}
    for line in todo:
        size, paper = line.split()[:2]; key = f'{size} {paper}'
        filter_jobs[key] = sha((OUT / f'{size}-{paper}-1.escpr').read_bytes())
        base = (OUT / f'{size}-{paper}-3.escpr').read_bytes()
        if paper in MAC_NUMBERS: base = set_paper_number(base, MAC_NUMBERS[paper])
        cases = {'color': add_commands(base, bw=False)}
        cases['color one-direction'] = set_one_direction(cases['color'])
        if paper not in NO_BW: cases |= {'bw': add_commands(base, bw=True), 'bw sliders': add_commands(base, bw=True, **sliders)}
        for c, data in cases.items(): tool_jobs[f'{key} {c}'] = sha(commands(data))
    target = ROOT / 'proofsheet/backend/escpr/testdata/jobs.json'; target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps({'filterRle': filter_jobs, 'toolCommands': tool_jobs, 'pages': {s: sha((OUT / f'{s}-page.rgb').read_bytes()[2:]) for s in SIZES}}, indent=1) + '\n')
    print(len(filter_jobs), 'complete jobs,', len(tool_jobs), 'command sets')


main()
