/** Checks before printing. */
import { EPSON_FEEDERS, EPSON_NO_BW, EPSON_PIXELS, PYTHON_PAPERS } from './catalog';
import { borderlessState, feederMargin, feederTakes, layoutOf, ppiOf, profileFor, type Ctx } from './geometry';
import { loadedProblem, type LoadedPaper } from './loaded';
import type { Lot, Sheet } from './types';
import { len, size } from './units';

export interface Check { level: 'err' | 'warn'; text: string }

/** loaded: the paper that is set on the printer, if it was asked. */
export function checkSheet(cx: Ctx, sh: Sheet, lots: Record<string, Lot>, loaded?: LoadedPaper[]): Check[] {
  const out: Check[] = [], { catalog, printer, units } = cx, P = catalog.papers[sh.paper], M = catalog.media[sh.media], F = catalog.feeders[sh.source];
  const err = (text: string) => out.push({ level: 'err', text }), warn = (text: string) => out.push({ level: 'warn', text });
  if (!P) { err('The paper of this sheet no longer exists'); return out; }
  if (!M) { err('The size of this sheet no longer exists'); return out; }
  const feederName = (f: string) => (catalog.feeders[f]?.name ?? f).toLowerCase();
  if (M.w > printer.maxW) err(`${M.label} is wider than the ${printer.name} takes (${len(printer.maxW, units)})`);
  if (!P.sizes.includes(sh.media)) warn(`${P.short} isn’t sold in ${M.label}. Check your stock.`);
  if (!P.feeds.includes(sh.source)) err(`${P.short} must feed from the ${P.feeds.map(feederName).join(' or ') || 'feeder set in its paper settings'}`);
  if (!printer.feeders.includes(sh.source)) err(`The ${printer.name} has no ${feederName(sh.source)}`);
  if (!feederTakes(catalog, sh.source, sh.media)) err(`${F.name} doesn’t take ${M.label}`);
  if (!!M.roll !== !!F?.roll) err(M.roll ? 'Roll media needs the roll feeder' : 'The roll feeder needs roll media');
  if (sh.borderless) { const b = borderlessState(cx, sh); if (!b.ok) err('Borderless: ' + b.why); }
  else if (sh.layout.kind === 'grid') {
    const s = feederMargin(catalog, sh.source);
    if (sh.layout.mb < s.b) warn(`Bottom margin raised to the ${feederName(sh.source)}’s ${len(s.b, units)} minimum`);
  }
  const route = printer.route;
  if (route.kind === 'epson') {
    if (!EPSON_PIXELS[sh.media]) err(`The direct ET-8550 route can’t print ${M.label} yet`);
    const E = EPSON_FEEDERS[sh.source];
    if (!E) err(`The direct ET-8550 route can’t use the ${feederName(sh.source)}. Choose its feeders in the printer settings.`);
    else if (P.driverName && E.not?.includes(P.driverName)) err(`Epson does not allow ${P.short} in ${F.name}`);
    if (route.python && sh.source !== 'et-rear') err('The older Python tools print only from the rear feeder');
    if (route.python && P.driverName && !(PYTHON_PAPERS as readonly string[]).includes(P.driverName)) err(`The older Python tools can’t print on ${P.short}`);
    const other = loadedProblem(catalog, sh, loaded, units); if (other) warn(other);
    if (!P.driverName) err(`The direct ET-8550 route doesn’t know ${P.short}. Choose its matching Epson paper in the paper editor.`);
  }
  if (sh.color.mode === 'app') {
    const profile = profileFor(catalog, printer.id, sh), standIn = profile?.standIn;
    if (!profile) (route.kind === 'none' ? warn : err)(`No ${printer.name} profile for ${P.short}. Import its ICC profile, or let the printer handle color.`);
    if (standIn) warn(`There is no profile for ${P.short} in the ${printer.name}. The one for ${standIn} stands in, so colors may be off.`);
    if (route.kind === 'epson') err('The direct ET-8550 route can’t switch off the printer’s own color conversion yet, so the paper profile would be applied twice. Let the printer handle color, use a system print queue, or save a file.');
    if (route.kind === 'cups' && !route.noColorOptions.trim()) warn('No “color off” options are set for this print queue, so the driver may change the colors again. Set them in the printer settings.');
  }
  if (sh.color.mode === 'bw') {
    if (route.kind === 'epson' && !route.python && sh.color.bw.highlightPoint === 'on') err('Highlight point “On” isn’t possible with the built-in printing. Choose “Off” or “Full page”.');
    if (!printer.abw || route.kind !== 'epson') err(`Advanced B&W needs the direct ET-8550 route`);
    else if (P.driverName && EPSON_NO_BW.has(P.driverName)) err(`Epson does not allow Advanced B&W on ${P.short}`);
  }
  const lo = layoutOf(cx, sh), low = new Set<string>();
  for (const it of lo.items) {
    const photo = cx.photos[it.id], p = ppiOf(photo, it), text = `${photo.name} prints at ${p} ppi at ${size(it.w, it.h, units)}`;
    if (p < 200 && !low.has(text)) { low.add(text); warn(text); }
  }
  for (const id of new Set(lo.items.map(i => i.id))) if (cx.photos[id].missing) err(`The file of ${cx.photos[id].name} is missing`);
  if (!lo.items.length) warn('This sheet has no photos yet');
  const lot = lots[sh.paper];
  if (lot && lot.unit === 'sheets' && typeof lot.left === 'number' && !M.roll && lot.left < 3) warn(`Only ${lot.left} sheets of ${P.short} left in this box`);
  return out;
}
export const hasErrors = (c: Check[]) => c.some(x => x.level === 'err');
