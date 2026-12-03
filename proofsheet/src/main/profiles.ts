import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, extname, join } from 'node:path';
import type { InstalledProfile, ProfileFile } from '@shared/ipc';
import { parseProfile } from '@shared/icc/profile';
import { BadRequest, str } from './check';

const MAX = 16 << 20;
const isIcc = (f: string) => ['.icc', '.icm'].includes(extname(f).toLowerCase());

/** Where systems keep ICC profiles. */
function folders(): string[] {
  if (process.env.PROOFSHEET_PROFILES) return process.env.PROOFSHEET_PROFILES.split(delimiter);      // for tests
  const h = homedir();
  return process.platform === 'darwin'
    ? ['/Library/ColorSync/Profiles', join(h, 'Library/ColorSync/Profiles'), '/Library/Printers']
    : ['/usr/share/color/icc', '/usr/local/share/color/icc', join(h, '.local/share/icc'), join(h, '.local/share/color/icc'), join(h, '.color/icc')];
}

/** Imported ICC files, stored under their SHA-256. */
export class Profiles {
  private known = new Set<string>();
  constructor(private readonly folder: string) {}

  async store(fileName: string, data: Uint8Array): Promise<string> {
    if (data.length > MAX) throw new BadRequest('This file is too big for an ICC profile.');
    parseProfile(data);
    const id = createHash('sha256').update(data).digest('hex');
    await mkdir(this.folder, { recursive: true });
    await writeFile(join(this.folder, id + '.icc'), data, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST') throw e; });
    void fileName;
    return id;
  }
  async importFile(path: string): Promise<ProfileFile> {
    const s = await stat(path);
    if (!s.isFile() || s.size > MAX) throw new BadRequest('This file is too big for an ICC profile.');
    const data = new Uint8Array(await readFile(path));
    return { fileId: await this.store(basename(path), data), fileName: basename(path), bytes: data };
  }
  importPath(path: unknown): Promise<ProfileFile> {
    const p = str(path);
    if (!this.known.has(p)) throw new BadRequest('This profile is not in the list.');
    return this.importFile(p);
  }
  async read(id: unknown): Promise<Uint8Array | null> {
    if (!/^[0-9a-f]{64}$/.test(str(id))) throw new BadRequest('Not a profile id.');
    return readFile(join(this.folder, id + '.icc')).then(b => new Uint8Array(b), () => null);
  }
  path(id: string) { return join(this.folder, id + '.icc'); }

  /** RGB printer profiles that came with the system or a printer driver. */
  async installed(): Promise<InstalledProfile[]> {
    const out: InstalledProfile[] = [], seen = new Set<string>();
    const walk = async (dir: string, depth: number): Promise<void> => {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const p = join(dir, e.name);
        if (e.isDirectory() && depth > 0) await walk(p, depth - 1);
        else if (e.isFile() && isIcc(e.name) && out.length < 2000) {
          const head = await header(p); if (!head || head.cls !== 'prtr' || head.space !== 'RGB ') continue;
          const data = await readFile(p).catch(() => null); if (!data || data.length > MAX) continue;
          try {
            const d = parseProfile(new Uint8Array(data)), key = d.description + data.length;
            if (seen.has(key)) continue;
            seen.add(key); this.known.add(p);
            out.push({ path: p, fileName: e.name, description: d.description || e.name, size: data.length });
          } catch { /* not usable */ }
        }
      }
    };
    for (const f of folders()) await walk(f, 6);
    return out.sort((a, b) => a.description.localeCompare(b.description));
  }
}

async function header(p: string) {
  const h = await open(p).catch(() => null); if (!h) return null;
  try {
    const b = Buffer.alloc(40); await h.read(b, 0, 40, 0);
    return b.toString('latin1', 36, 40) === 'acsp' ? { cls: b.toString('latin1', 12, 16), space: b.toString('latin1', 16, 20) } : null;
  } finally { await h.close(); }
}
