/**
 * The papers Proofsheet starts with, and which ICC profiles on this computer belong to them.
 * Profiles belong to Epson and Canon, so none come with Proofsheet. They are found where the
 * printer software puts them.
 */
import { EPSON_FEEDERS, EPSON_PIXELS } from './catalog';
import type { InstalledProfile } from './ipc';
import type { Catalog, Media, Paper, Printer } from './types';
import { inch } from './units';

// ---- Epson papers in the ET-8550 -------------------------------------------------------------------
const epsonPaper = (id: string, name: string, surface: string, black: string, known = true): Paper => ({
  id: 'et-' + id, name: 'Epson ' + name, short: name, surface, black, oba: null, platen: '', dry: 0, borderless: false,
  feeds: Object.keys(EPSON_FEEDERS).filter(f => !EPSON_FEEDERS[f].not?.includes(id)), sizes: Object.keys(EPSON_PIXELS), ...(known ? { driverName: id } : {}), profiles: {}
});
export const EPSON_PAPERS = [
  epsonPaper('premium-glossy', 'Premium Glossy', 'Glossy', 'PK'), epsonPaper('premium-semigloss', 'Premium Semigloss', 'Semigloss', 'PK'),
  // The direct route's tool has no setting for Luster yet.
  epsonPaper('premium-luster', 'Premium Luster', 'Luster', 'PK', false), epsonPaper('photo-paper-glossy', 'Photo Paper Glossy', 'Glossy', 'PK'),
  epsonPaper('ultra-glossy', 'Ultra Glossy', 'Glossy', 'PK'), epsonPaper('matte', 'Matte', 'Matte', 'MK'),
  epsonPaper('velvet-fine-art', 'Velvet Fine Art', 'Matte', 'MK'), epsonPaper('photo-quality-ink-jet', 'Photo Quality Ink Jet', 'Matte', 'MK'),
  { ...epsonPaper('plain', '', 'Plain', ''), name: 'Plain paper', short: 'Plain paper' }
];
/** The end of Epson's profile names. Plain paper has no profile that we know of. */
const EPSON_LABELS: Record<string, string> = {
  'et-premium-glossy': 'Premium Glossy', 'et-premium-semigloss': 'Premium Semigloss', 'et-premium-luster': 'Premium Luster', 'et-photo-paper-glossy': 'Photo Glossy',
  'et-ultra-glossy': 'Ultra Glossy', 'et-matte': 'Matte', 'et-velvet-fine-art': 'Velvet Fine Art', 'et-photo-quality-ink-jet': 'Photo Quality Ink Jet'
};

// ---- Canon papers ------------------------------------------------------------------------------------
/**
 * Canon's paper names, as they end Canon's profile names (Canon's guide "About ICC Profiles").
 * `like`: the Epson paper whose setting and profile stand in for it in the ET-8550. Chosen by us,
 * by surface. Neither Canon nor Epson recommends it.
 */
export const CANON_PAPERS: { label: string; surface: string; like: string | null }[] = [
  { label: 'Photo Paper Pro Platinum', surface: 'Glossy', like: 'ultra-glossy' }, { label: 'Photo Paper Pro Crystal Grade', surface: 'Glossy', like: null },
  { label: 'Photo Paper Plus Glossy II', surface: 'Glossy', like: 'premium-glossy' }, { label: 'Photo Paper Plus Glossy II A', surface: 'Glossy', like: null },
  { label: 'Photo Paper Pro Luster', surface: 'Luster', like: 'premium-luster' }, { label: 'Photo Paper Plus Semi-Gloss', surface: 'Semigloss', like: 'premium-semigloss' },
  { label: 'Photo Paper Pro Premium Matte', surface: 'Matte', like: 'matte' }, { label: 'Photo Paper Pro Premium Matte A', surface: 'Matte', like: null },
  { label: 'Premium Fine Art Smooth', surface: 'Matte', like: 'velvet-fine-art' }, { label: 'Premium Fine Art Rough', surface: 'Matte', like: null },
  { label: 'Matte Photo Paper', surface: 'Matte', like: 'matte' }, { label: 'Lightweight Photo Paper', surface: '', like: null }, { label: 'Heavyweight Photo Paper', surface: '', like: null },
  { label: 'Heavyweight Fine Art Paper', surface: 'Matte', like: null }, { label: 'Extra Heavyweight Fine Art Paper', surface: 'Matte', like: null },
  { label: 'Canvas', surface: 'Canvas', like: null }, { label: 'Japanese Paper Washi', surface: 'Matte', like: null }, { label: 'Baryta Photo Paper', surface: 'Baryta', like: null }
];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const matte = (surface: string) => /matte|canvas/i.test(surface);
export const canonPaper = (c: (typeof CANON_PAPERS)[number]): Paper => ({
  id: 'ca-' + slug(c.label), name: 'Canon ' + c.label, short: c.label.replace(/^Photo Paper /, ''), surface: c.surface, black: matte(c.surface) ? 'MK' : 'PK', oba: null, platen: '', dry: 0, borderless: false,
  // Nobody says if they fit into the cassettes. Whoever knows can tick them in the paper editor.
  feeds: ['et-rear', 'auto'], sizes: Object.keys(EPSON_PIXELS), profiles: {},
  // Luster's own setting is missing in the tool, so the closest one it knows is used.
  ...(c.like ? { driverName: c.like === 'premium-luster' ? 'premium-semigloss' : c.like } : {})
});
export const POSTCARD: Media = { id: 'postcard', label: 'Postcard 100 × 148 mm', w: 100000, h: 148000 };
const selphyPaper: Paper = { id: 'ca-kp-postcard', name: 'Canon KP postcard (SELPHY)', short: 'KP postcard', surface: 'Glossy', black: '', oba: null, platen: '', dry: 0, borderless: true, feeds: ['auto'], sizes: ['postcard'], profiles: {} };
const selphy = (queue: string | undefined): Printer => ({ id: 'selphy', name: 'Canon SELPHY CP1500', route: queue ? { kind: 'cups', queue, options: '', noColorOptions: '' } : { kind: 'none' }, maxW: POSTCARD.w, borderlessWidths: [POSTCARD.w], feeders: ['auto'], abw: false });

// ---- what is on this computer ------------------------------------------------------------------------
export interface ProfilePlan { paper: string; printer: string; path: string; /** Set when the profile was made for another paper. */ standIn?: string }
export interface Plan { printers: Printer[]; papers: Paper[]; profiles: ProfilePlan[] }

const squeeze = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** A print queue whose name says it is this printer. Only when there is exactly one. */
export const queueFor = (model: string, queues: string[]) => { const q = queues.filter(x => squeeze(x).includes(squeeze(model))); return q.length === 1 ? q[0] : undefined; };

/** What to add to the catalog. Only fills gaps: nothing that is there is changed or removed. */
export function planDefaults(cat: Catalog, installed: InstalledProfile[], queues: string[]): Plan {
  const plan: Plan = { printers: [], papers: [], profiles: [] }, has = (paper: string, printer: string) => !!cat.papers[paper]?.profiles[printer] || plan.profiles.some(p => p.paper === paper && p.printer === printer);
  const paper = (p: Paper) => { if (!cat.papers[p.id] && !plan.papers.some(x => x.id === p.id)) plan.papers.push(p); };
  const printer = (p: Printer) => { if (!cat.printers[p.id] && !plan.printers.some(x => x.id === p.id)) plan.printers.push(p); };
  const add = (p: ProfilePlan) => { if (!has(p.paper, p.printer)) plan.profiles.push(p); };

  const epson = new Map<string, InstalledProfile>();
  for (const p of EPSON_PAPERS) {
    paper(p);
    const label = EPSON_LABELS[p.id], got = label && installed.find(x => new RegExp(`^EPSON ET-8550\\b.* ${label}$`, 'i').test(x.description.trim()));
    if (got) { epson.set(p.id, got); if (cat.printers.et8550) add({ paper: p.id, printer: 'et8550', path: got.path }); }
  }
  for (const c of CANON_PAPERS) {
    if (!c.like) continue;
    const p = canonPaper(c), like = epson.get('et-' + c.like); paper(p);
    if (like && cat.printers.et8550) add({ paper: p.id, printer: 'et8550', path: like.path, standIn: 'Epson ' + EPSON_LABELS['et-' + c.like] });
  }
  // Canon printers whose profiles are installed. The longest paper name that fits wins ("… II A" before "… II").
  const labels = [...CANON_PAPERS].sort((a, b) => b.label.length - a.label.length);
  for (const x of installed) {
    const text = x.description.trim().replace(/\s*-P$/, ''), c = /^canon\b/i.test(text) ? labels.find(l => text.toLowerCase().endsWith(' ' + l.label.toLowerCase())) : undefined;
    if (c) {
      const model = text.slice(0, -c.label.length).replace(/^canon\s*/i, '').replace(/[\s<>_-]+$/, '').trim(); if (!model) continue;
      const id = 'canon-' + slug(model), q = queueFor(model.replace(/\s*series$/i, ''), queues), p = canonPaper(c);
      printer({ id, name: 'Canon ' + model, route: q ? { kind: 'cups', queue: q, options: '', noColorOptions: '' } : { kind: 'none' }, maxW: inch(13), borderlessWidths: [], feeders: ['auto'], abw: false });
      paper(p); add({ paper: p.id, printer: id, path: x.path });
    } else if (/selphy\s*cp\s?-?1500/i.test(text)) {
      printer(selphy(queueFor('selphycp1500', queues))); paper(selphyPaper);
      if (/kp-?\s?\d+/i.test(text)) add({ paper: selphyPaper.id, printer: 'selphy', path: x.path });
    }
  }
  if (!plan.printers.some(p => p.id === 'selphy') && queueFor('selphycp1500', queues)) { printer(selphy(queueFor('selphycp1500', queues))); paper(selphyPaper); }
  return plan;
}
