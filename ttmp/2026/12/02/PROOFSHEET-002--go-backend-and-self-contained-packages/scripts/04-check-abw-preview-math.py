"""Compare our formulas for Epson's Advanced B&W preview with Epson Print Layout's own program. Nothing is printed.

.venv/bin/python -I SCRIPT REPOSITORY NUMBER_OF_RANDOM_SETTINGS
"""
import json, math, random, subprocess, sys
sys.path.insert(0, sys.argv[1] + '/tools')
import epl_colorctl as c

# a x^3 + b x^2 + c x + d: [below the limit, above it] for a raised slider, then the same for a lowered one
SHAPES = {
    'brightness': (25, -25, 0.502, [(-1.5101, 0.3422, 1.9059, 0), (1.3267, -3.7487, 3.6008, -0.1787)], [(1.5101, -0.3422, 0.0941, 0), (-1.3267, 3.7487, -1.6008, 0.1787)]),
    'shadow': (25, -25, 0, [(0.9631, -1.8606, 1.8977, 0)] * 2, [(-0.9551, 1.8544, 0.1006, 0)] * 2),
    'highlight': (25, -25, 0.6349, [(-1.0175, 0.9372, 1.1909, 0), (4.3528, -11.956, 11.02, -2.4163)], [(0.9806, -0.8906, 0.8059, 0), (-6.2314, 16.601, -12.807, 3.4372)]),
    'maxDensity': (1, -50, 0, [(-0.0824, 0.3291, 0.0303, 0.7232)] * 2, [(-0.0824, 0.3291, 0.0303, 0.7232)] * 2),
    'highlightPoint': (1, -1, 0, [(0, 0, 0.9608, 0)] * 2, [(0, 0, 0.9608, 0)] * 2),
}
def shape(x, name, v):
    up, down, limit, pos, neg = SHAPES[name]
    if not v: return x
    y = x
    if 0 <= x <= 1:
        a, b, k, d = (pos if v > 0 else neg)[0 if x <= limit else 1]; y = a * x ** 3 + b * x ** 2 + k * x + d
    return x + (y - x) * v / (up if v > 0 else down)
def contrast(x, v):
    if v > 0:
        y = x
        if 0 <= x <= 0.5: y = 2.9941 * x ** 3 + 0.3343 * x ** 2 + 0.0833 * x
        elif 0.5 < x <= 1: u = 1 - x; y = -2.9941 * u ** 3 - 0.3343 * u ** 2 + 0.0833 * x + 0.9167
        return x + (y - x) * v / 25
    if v < 0:
        y = x + (0.5 * x + 0.251 - x) * v / -25
        if x < 0.2: y *= 1 - (2 * math.asin((0.2 - x) / 0.2) / 3.14159265358979) ** 2
        elif x >= 0.8: y += (1 - y) * (2 * math.asin(min(1, (x - 0.8) / 0.19999999999999996)) / 3.14159265358979) ** 2
        return y
    return x
clamp = lambda x, hi=1: 0 if x < 0 else hi if x > hi else x
def tint(h, v):
    """How much each color bends: k in k x^2 + (1 - k) x."""
    X = 0.9643 * (h * 20 / 75 / 500 + 0.6120689655172413) ** 3; Z = 0.8251 * (0.6120689655172413 - v * 20 / 75 / 200) ** 3
    p = lambda t: clamp(t ** 0.45454545454545453)
    rgb = (p(3.134198998 * X - 0.37083819167435816 - 0.490662776 * Z), p(-0.978773813 * X + 0.4393981072267767 + 0.033500278 * Z), p(0.071894963 * X - 0.05251910207022312 + 1.405325194 * Z))
    return [(t - 0.512) / -0.24985600000000002 for t in rgb]
def lut(b, last):
    out, k = [], tint(b['horizontal'], b['vertical'])
    for i in range(256):
        x = clamp(shape(i / 255, 'brightness', b['brightness']))
        x = clamp(contrast(x, b['contrast']) * 255, 255)
        x = clamp(shape(x / 60, 'shadow', b['shadow']) * 60, 255)
        x = clamp(shape((x - 192) / 63, 'highlight', b['highlight']) * 63 + 192, 255)
        x = clamp(shape(x / 255, 'maxDensity', b['maxDensity'])); x = clamp(shape(x, 'highlightPoint', b['highlightPoint']))
        if b['gamma'] != 180 and x > 1e-07: x = x ** (b['gamma'] / 180)
        x = clamp(x); out.append([last[int((q * x * x + (1 - q) * x) * 255 + 0.5) & 255] for q in k])
    return out

NAMES = {'horizontal': 'CIRCLE_X', 'vertical': 'CIRCLE_Y', 'gamma': 'GAMMA', 'brightness': 'BRIGHTNESS', 'contrast': 'CONTRAST', 'shadow': 'SHADOW', 'highlight': 'HIGHLIGHT', 'maxDensity': 'MAX_OD', 'highlightPoint': 'HIGHLIGHT_POINT'}
def epson(b):
    r = c.request_for([v * 0x010101 for v in range(256)], 'abwp', abwp_values={'JKEY_ABWP_' + NAMES[k]: v for k, v in b.items()}, printer_queue=c.DEFAULT_PRINTER_QUEUE)
    p = subprocess.run([str(c.DEFAULT_ENGINE)], input=c.stdin_for('abwp', r), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=60)
    d = c.decode_reply(p.stdout); return [[(x := int(d[str(v * 0x010101)])) >> 16, (x >> 8) & 255, x & 255] for v in range(256)]
NEUTRAL = {'horizontal': 0, 'vertical': 0, 'gamma': 220, 'brightness': 0, 'contrast': 0, 'shadow': 0, 'highlight': 0, 'maxDensity': 0, 'highlightPoint': 0}
G = 1.2222222222222223
LAST = {'round': [int(255 * (i / 255) ** (1 / G) + 0.5) for i in range(256)], 'cut': [int(255 * (i / 255) ** (1 / G)) for i in range(256)], 'inverse round': [int(255 * (i / 255) ** G + 0.5) for i in range(256)]}

if __name__ == '__main__':
    base = epson(NEUTRAL)
    best = min(LAST, key=lambda n: sum(a != b for a, b in zip(base, lut(NEUTRAL, LAST[n]))))
    for n in LAST: print('last step', n, 'neutral: entries that differ', sum(a != b for a, b in zip(base, lut(NEUTRAL, LAST[n]))))
    rnd, all_n, bad, worst, wrong, kept = random.Random(17), 0, 0, 0, [], []
    R = {'horizontal': (-75, 75), 'vertical': (-75, 75), 'brightness': (-25, 25), 'contrast': (-25, 25), 'shadow': (-25, 25), 'highlight': (-25, 25), 'maxDensity': (-50, 0)}
    tests = [dict(NEUTRAL)] + [{**NEUTRAL, 'gamma': g} for g in (160, 180, 200, 240)] + [{**NEUTRAL, k: v} for k, r in R.items() for v in r] + [{**NEUTRAL, 'highlightPoint': h} for h in (1, 2)]
    for _ in range(int(sys.argv[2])):
        t = {k: rnd.randint(*r) if rnd.random() < 0.7 else 0 for k, r in R.items()}
        tests.append({**t, 'gamma': rnd.choice([160, 180, 200, 220, 240]), 'highlightPoint': rnd.choice([0, 1, 2])})
    for t in tests:
        a, b = epson(t), lut({**t, 'highlightPoint': min(1, t['highlightPoint'])}, LAST[best])
        d = [abs(x - y) for p, q in zip(a, b) for x, y in zip(p, q)]
        all_n += len(d); bad += sum(v > 0 for v in d); worst = max(worst, max(d))
        if any(d): wrong.append((sum(v > 0 for v in d), max(d), t))
        kept.append({'settings': t, 'rgb': a})
    print(f'{len(tests)} settings, {all_n} values: {bad} differ, by at most {worst}; settings with a difference: {len(wrong)}; last step: {best}')
    for w in sorted(wrong, key=lambda w: -w[0])[:8]: print('  ', w)
    if len(sys.argv) > 3: json.dump(kept, open(sys.argv[3], 'w'))
