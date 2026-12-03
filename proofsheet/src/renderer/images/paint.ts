/** Paints the demo photos, as the prototype does. */
import { DEMO_PAINT } from '@shared/demo';
import { rng } from '@shared/units';

const rgba = (h: string, a: number) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return `rgba(${r},${g},${b},${a})`; };

export function paint(id: string, px: [number, number]): OffscreenCanvas {
  const [pw, ph] = px, L = 960, W = pw >= ph ? L : Math.round((L * pw) / ph), H = pw >= ph ? Math.round((L * ph) / pw) : L;
  const cv = new OffscreenCanvas(W, H), x = cv.getContext('2d', { willReadFrequently: true })!, p = DEMO_PAINT[id] ?? {}, r = rng(id.charCodeAt(0) * 7919 + id.length * 104729);
  if (p.rock) {
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, p.rock[0]); g.addColorStop(1, p.rock[1]); x.fillStyle = g; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { x.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.18)'; x.lineWidth = 1 + r() * 3; x.beginPath(); const a = r() * W, b = r() * H; x.moveTo(a, b); x.lineTo(a + (r() - 0.5) * 60, b + r() * 90); x.stroke(); }
    x.strokeStyle = 'rgba(20,18,16,.6)'; x.lineWidth = 3;
    for (let k = 0; k < 5; k++) { x.beginPath(); let a = r() * W, b = 0; x.moveTo(a, b); while (b < H) { a += (r() - 0.5) * 50; b += 30 + r() * 40; x.lineTo(a, b); } x.stroke(); }
  } else if (p.sky) {
    const g = x.createLinearGradient(0, 0, 0, H * 0.75); g.addColorStop(0, p.sky[0]); g.addColorStop(1, p.sky[1]); x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  if (p.stars) for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; x.fillRect(r() * W, r() * H * 0.55, 1.6, 1.6); }
  if (p.sun) {
    const [sx, sy, sr, sc] = p.sun, cx = sx * W, cy = sy * H, R = sr * W, g = x.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * 6);
    g.addColorStop(0, rgba(sc, 0.55)); g.addColorStop(1, rgba(sc, 0)); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = sc; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
  }
  for (const [col, base, amp, freq, seed, smooth] of p.ridges ?? []) {
    const q = rng(seed * 977), phase = [q() * 6, q() * 6, q() * 6], n = smooth ? 60 : 160;
    x.beginPath(); x.moveTo(0, H);
    for (let i = 0; i <= n; i++) {
      const t = i / n; let y = base * H - amp * H * (0.55 * Math.sin(t * freq * 6.28 + phase[0]) + 0.3 * Math.sin(t * freq * 14.4 + phase[1]) + (smooth ? 0 : 0.18 * Math.sin(t * freq * 44 + phase[2])));
      if (!smooth) y += (q() - 0.5) * amp * H * 0.22;
      x.lineTo(t * W, y);
    }
    x.lineTo(W, H); x.closePath(); x.fillStyle = col; x.fill();
  }
  if (p.water) {
    const [a, b, y0] = p.water, g = x.createLinearGradient(0, y0 * H, 0, H); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, y0 * H, W, H);
    if (p.sun) { x.fillStyle = rgba(p.sun[3], 0.35); for (let i = 0; i < 40; i++) x.fillRect(p.sun[0] * W - 30 + (r() - 0.5) * 40, y0 * H + i * ((H * (1 - y0)) / 40), 60 * r() + 10, 2); }
  }
  if (p.trees) {
    const [c, y0] = p.trees; x.fillStyle = c;
    for (let i = 0; i < 70; i++) { const tx = r() * W, th = H * (0.08 + r() * 0.2), tw = th * 0.28; x.beginPath(); x.moveTo(tx, y0 * H - th); x.lineTo(tx - tw, y0 * H + 4); x.lineTo(tx + tw, y0 * H + 4); x.fill(); }
    x.fillRect(0, y0 * H, W, H);
  }
  if (p.fog) { const g = x.createLinearGradient(0, H * 0.3, 0, H); g.addColorStop(0, 'rgba(240,244,240,0)'); g.addColorStop(0.5, `rgba(240,244,240,${p.fog})`); g.addColorStop(1, 'rgba(240,244,240,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  if (p.flowers) { const [c, y0] = p.flowers; for (let i = 0; i < 900; i++) { const yy = y0 * H + Math.pow(r(), 0.7) * (1 - y0) * H, s = 1.5 + (yy / H - y0) * 22 * r(); x.fillStyle = r() < 0.85 ? c : '#f2c94c'; x.beginPath(); x.arc(r() * W, yy, s, 0, 7); x.fill(); } }
  if (p.salt) {
    x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 1.2;
    for (let i = 0; i < 160; i++) { const yy = H * 0.55 + r() * H * 0.45, xx = r() * W, s = 12 + (yy / H) * 50; x.beginPath(); for (let k = 0; k < 7; k++) { const a = (k / 6) * 6.283; x.lineTo(xx + Math.cos(a) * s, yy + Math.sin(a) * s * 0.35); } x.stroke(); }
  }
  const d = x.getImageData(0, 0, W, H), a = d.data;
  for (let i = 0; i < a.length; i += 4) { const n = (r() - 0.5) * 12; a[i] += n; a[i + 1] += n; a[i + 2] += n; }
  x.putImageData(d, 0, 0);
  return cv;
}
