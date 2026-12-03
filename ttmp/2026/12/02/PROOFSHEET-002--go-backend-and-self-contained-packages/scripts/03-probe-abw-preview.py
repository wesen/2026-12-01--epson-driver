"""Ask Epson Print Layout, on this Mac, how its Advanced B&W preview changes gray. Nothing is printed.

.venv/bin/python -I SCRIPT REPOSITORY OUTPUT.json
"""
import itertools, json, random, subprocess, sys
sys.path.insert(0, sys.argv[1] + '/tools')
import epl_colorctl as c
def ask(colors, **kw):
    v = {'JKEY_ABWP_' + k: x for k, x in kw.items()}
    r = c.request_for(colors, 'abwp', abwp_values=v, printer_queue=c.DEFAULT_PRINTER_QUEUE)
    p = subprocess.run([str(c.DEFAULT_ENGINE)], input=c.stdin_for('abwp', r), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=60)
    d = c.decode_reply(p.stdout); return [int(d[str(x)]) for x in colors]
ramp = lambda **kw: ask([v * 0x010101 for v in range(256)], **kw)
G = lambda l: [(x >> 8) & 255 for x in l]
base = G(ramp()); out = {'base': base}
tests = {'GAMMA': [180, 200, 240, 260], 'BRIGHTNESS': [-25, -10, 10, 25], 'CONTRAST': [-25, 10, 25], 'SHADOW': [-25, 25], 'HIGHLIGHT': [-25, 25], 'MAX_OD': [-50, -25], 'HIGHLIGHT_POINT': [1], 'CIRCLE_X': [20], 'CIRCLE_Y': [20]}
for k, vs in tests.items():
    for v in vs:
        try: r = ramp(**{k: v}); out[f'{k}={v}'] = [(x >> 16, (x >> 8) & 255, x & 255) for x in r]; g = G(r); print(f'{k}={v:4}', 'at 0,32,64,128,192,224,255:', [g[i] for i in (0, 32, 64, 128, 192, 224, 255)], 'largest change', max((abs(a - b) for a, b in zip(g, base))), 'rises' if all(b >= a for a, b in zip(g, g[1:])) else 'NOT monotone', 'neutral' if all(len({x >> 16, (x >> 8) & 255, x & 255}) == 1 for x in r) else 'tinted')
        except Exception as e: print(k, v, 'failed', type(e).__name__, str(e)[:100])
print('base          ', [base[i] for i in (0, 32, 64, 128, 192, 224, 255)])
# Does every color still depend only on its gray?
s = random.Random(5).sample(range(1 << 24), 1500); gray = lambda x: (30 * (x >> 16) + 59 * ((x >> 8) & 255) + 11 * (x & 255)) // 100
for kw in ({'BRIGHTNESS': 20, 'CONTRAST': -10, 'GAMMA': 240}, {'CIRCLE_X': 30, 'SHADOW': 15}):
    t = ramp(**kw); a = ask(s, **kw); print('only gray matters', kw, sum(x != t[gray(v)] for v, x in zip(s, a)), 'of', len(s), 'differ')
# Do two sliders simply follow each other?
b, k, both = (G(ramp(**q)) for q in ({'BRIGHTNESS': 20}, {'CONTRAST': 20}, {'BRIGHTNESS': 20, 'CONTRAST': 20}))
print('sum of both changes vs real: largest difference', max(abs((x - z) + (y - z) + z - w) for x, y, z, w in zip(b, k, base, both)))
json.dump(out, open(sys.argv[2], 'w'))

g = lambda **k: G(ramp(**k))
# Gamma as a plain power?
for v in (160, 170, 180, 190, 200, 210, 220, 230, 240, 250):
    try: t = g(GAMMA=v); print('gamma', v, 'power g/220: largest error', round(max(abs(a - 255 * (i / 255) ** (v / 220)) for i, a in enumerate(t)), 2))
    except Exception: print('gamma', v, 'not accepted')
sl = {'GAMMA': 200, 'BRIGHTNESS': 15, 'CONTRAST': 15, 'SHADOW': 20, 'HIGHLIGHT': -20, 'MAX_OD': -30}
one = {k: g(**{k: v}) for k, v in sl.items()}
for a, b in itertools.combinations(sl, 2):
    t = g(**{a: sl[a], b: sl[b]}); e = lambda x, y: max(abs(y[x[i]] - t[i]) for i in range(256))
    print(f'{a}+{b}: first {a} then {b}: off by at most {e(one[a], one[b])}; the other way: {e(one[b], one[a])}')
