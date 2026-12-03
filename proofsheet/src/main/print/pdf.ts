import { open, type FileHandle } from 'node:fs/promises';
import { once } from 'node:events';
import { createDeflate, deflateSync, type Deflate } from 'node:zlib';
import type { PageInfo, PageWriter } from './tiff';

/** Writes a one-page PDF: one picture that fills the page exactly. */
export class PdfWriter implements PageWriter {
  private f!: FileHandle; private at = 0; private offs: number[] = []; private z!: Deflate; private writing: Promise<unknown> = Promise.resolve(); private start = 0; private done = 0; private failed: Error | null = null;
  private constructor(private readonly p: PageInfo) {}
  static async open(p: PageInfo) { const w = new PdfWriter(p); w.f = await open(p.path, 'w'); await w.head(); return w; }

  private async put(b: Buffer | string) { const d = typeof b === 'string' ? Buffer.from(b, 'latin1') : b; const at = this.at; this.at += d.length; await this.f.write(d, 0, d.length, at); }
  private async obj(n: number, body: string) { this.offs[n] = this.at; await this.put(`${n} 0 obj\n${body}\nendobj\n`); }

  private async head() {
    const { width, height, ppi, icc, title } = this.p, w = ((width * 72) / ppi).toFixed(3), h = ((height * 72) / ppi).toFixed(3), draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    await this.put(Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1'));
    await this.obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>');
    await this.obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    await this.obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents 4 0 R /Resources << /XObject << /I 5 0 R >> >> >>`);
    await this.obj(4, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    await this.obj(7, `<< /Producer (Proofsheet) /Title (${title.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&')}) >>`);
    if (icc) { const d = deflateSync(icc); this.offs[8] = this.at; await this.put(`8 0 obj\n<< /N 3 /Alternate /DeviceRGB /Filter /FlateDecode /Length ${d.length} >>\nstream\n`); await this.put(d); await this.put('\nendstream\nendobj\n'); }
    this.offs[5] = this.at;
    await this.put(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 /ColorSpace ${icc ? '[/ICCBased 8 0 R]' : '/DeviceRGB'} /Interpolate false /Filter /FlateDecode /Length 6 0 R >>\nstream\n`);
    this.start = this.at;
    this.z = createDeflate({ level: 6 });
    this.z.on('data', (d: Buffer) => { this.writing = this.writing.then(() => this.put(d)).catch((e: Error) => { this.failed = e; }); });
  }
  async band(rgb: Uint8Array) {
    const rows = rgb.length / (this.p.width * 3);
    if (!Number.isInteger(rows) || this.done + rows > this.p.height) throw new Error('A band has the wrong size.');
    this.done += rows;
    if (!this.z.write(rgb)) await once(this.z, 'drain');
    await this.writing;
    if (this.failed) throw this.failed;
  }
  async finish() {
    if (this.done !== this.p.height) throw new Error('The page is not complete.');
    const end = once(this.z, 'end'); this.z.end(); await end; await this.writing;
    if (this.failed) throw this.failed;
    const length = this.at - this.start;
    await this.put('\nendstream\nendobj\n'); await this.obj(6, String(length));
    const xref = this.at, n = this.offs.length;
    let t = `xref\n0 ${n}\n0000000000 65535 f \n`;
    for (let i = 1; i < n; i++) t += `${String(this.offs[i]).padStart(10, '0')} 00000 n \n`;
    await this.put(`${t}trailer\n<< /Size ${n} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    await this.f.sync(); await this.f.close();
  }
  async abort() { this.z.destroy(); await this.f.close().catch(() => undefined); }
}
