/** The Go program that prints on the ET-8550. It is inside the app and only talks to it. */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { request, type ClientRequest, type IncomingMessage } from 'node:http';
import type { FoundPrinter, PrintResult } from '@shared/ipc';
import type { PageWriter } from './print/tiff';

export interface BuiltInSpec { paper: string; size: string; bw: object | null; uri: string; width: number; height: number; dryRun: boolean }
interface Running { port: number; token: string; child: ChildProcess }
const text = async (m: IncomingMessage) => { let s = ''; m.setEncoding('utf8'); for await (const d of m) s += d; return s; };
const specHeader = (s: BuiltInSpec) => ({ 'X-Proofsheet-Spec': Buffer.from(JSON.stringify({ ...s, bw: s.bw ?? undefined })).toString('base64') });

export class Backend {
  private running: Promise<Running> | null = null;
  constructor(private readonly program: string) {}

  private start(): Promise<Running> {
    return this.running ??= new Promise<Running>((resolve, reject) => {
      const fail = (why: string) => { this.running = null; reject(new Error(why)); };
      const token = randomBytes(32).toString('hex'), child = spawn(this.program, ['serve'], { stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', err = '';
      const t = setTimeout(() => { child.kill(); fail('The printing part of Proofsheet did not start.'); }, 15000);
      child.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(t); fail(e.code === 'ENOENT' ? `The printing part of Proofsheet is missing: ${this.program}` : e.message); });
      child.on('exit', () => { clearTimeout(t); this.running = null; reject(new Error(`The printing part of Proofsheet stopped. ${err.trim()}`)); });
      child.stderr.setEncoding('utf8').on('data', (d: string) => { err = (err + d).slice(-2000); });
      child.stdout.setEncoding('utf8').on('data', (d: string) => {
        out += d; const i = out.indexOf('\n'); if (i < 0) return;
        clearTimeout(t);
        try { resolve({ port: (JSON.parse(out.slice(0, i)) as { port: number }).port, token, child }); } catch { child.kill(); fail('The printing part of Proofsheet did not start.'); }
      });
      // The token goes in here and not as an argument, where other programs could see it. Closing this pipe stops the program.
      child.stdin.on('error', () => undefined); child.stdin.write(token + '\n');
    });
  }
  private async open(method: string, path: string, headers: Record<string, string | number>): Promise<ClientRequest> {
    const r = await this.start();
    return request({ host: '127.0.0.1', port: r.port, method, path, agent: false, headers: { Authorization: 'Bearer ' + r.token, ...headers } });
  }
  async call<T>(method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<T> {
    const data = body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0), q = await this.open(method, path, { ...headers, 'Content-Length': data.length });
    const answer = new Promise<IncomingMessage>((f, no) => { q.on('response', f); q.on('error', no); });
    q.end(data);
    const a = await answer, json = JSON.parse(await text(a)) as T & { error?: string };
    if (a.statusCode !== 200) throw new Error(json.error ?? `Status ${a.statusCode}`);
    return json;
  }
  /** Where a page goes, band by band. The settings are checked before. */
  async page(spec: BuiltInSpec): Promise<BackendPage> {
    await this.call('POST', '/api/check', {}, specHeader(spec));
    return new BackendPage(await this.open('POST', '/api/print', { ...specHeader(spec), 'Content-Length': 3 * spec.width * spec.height }));
  }
  async find(): Promise<FoundPrinter[]> { return this.call('GET', '/api/printer/discover'); }
  async tool(tool: 'nozzle-check' | 'clean', uri: string): Promise<PrintResult> {
    let sent = false;
    try { await this.start(); sent = true; return await this.call<PrintResult>('POST', '/api/printer/' + tool, { uri }); }
    catch (e) { return { state: sent ? 'unclear' : 'failed', message: (e as Error).message, details: '' }; }
  }
}

export class BackendPage implements PageWriter {
  private readonly answer: Promise<IncomingMessage>;
  private ended = false;
  constructor(private readonly q: ClientRequest) {
    this.answer = new Promise((f, no) => { q.on('response', f); q.on('error', no); });
    this.answer.catch(() => undefined);
  }
  async band(rgb: Uint8Array) {
    if (this.q.destroyed) throw new Error('The printing part of Proofsheet stopped. Nothing was printed.');
    if (!this.q.write(rgb)) await Promise.race([new Promise(f => this.q.once('drain', f)), new Promise(f => this.q.once('close', f))]);
  }
  async finish() { this.ended = true; this.q.end(); await this.answer.catch(() => undefined); }
  async abort() { this.q.destroy(); }
  async result(): Promise<PrintResult> {
    try {
      const a = await this.answer, j = JSON.parse(await text(a)) as PrintResult & { error?: string };
      return a.statusCode === 200 ? j : { state: 'failed', message: `Not printed: ${j.error ?? a.statusCode}`, details: '' };
    } catch (e) {
      // Once the whole page was handed over, it may be on its way to the printer.
      return this.ended ? { state: 'unclear', message: 'The printing part of Proofsheet stopped. A page may have printed. Check the printer before trying again.', details: (e as Error).message }
        : { state: 'failed', message: 'The printing part of Proofsheet stopped. Nothing was printed.', details: (e as Error).message };
    }
  }
}
