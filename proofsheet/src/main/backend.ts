/** The Go program that keeps the data and prints. It is inside the app and only talks to it. */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { request, type ClientRequest, type IncomingMessage } from 'node:http';
import type { PrintProgress, PrintResult } from '@shared/ipc';

interface Running { port: number; token: string; child: ChildProcess }
type Body = object | string | Uint8Array;

/** The whole answer, without making more copies of a big photo than needed. */
async function all(m: IncomingMessage): Promise<Uint8Array> {
  const n = Number(m.headers['content-length'] ?? -1);
  if (n < 0) { const parts: Buffer[] = []; for await (const d of m) parts.push(d as Buffer); return new Uint8Array(Buffer.concat(parts)); }
  const out = new Uint8Array(n); let at = 0;
  for await (const d of m) { out.set(d as Buffer, at); at += (d as Buffer).length; }
  if (at !== n) throw new Error('The answer is not complete.');
  return out;
}
/** Answers come line by line while a page is being printed. The last line is the result. */
async function lines(m: IncomingMessage, tell: (p: PrintProgress) => void): Promise<PrintResult> {
  let rest = '', result: PrintResult | null = null;
  const line = (s: string) => { if (!s) return; const v = JSON.parse(s) as { progress?: PrintProgress; result?: PrintResult }; if (v.progress) tell(v.progress); if (v.result) result = v.result; };
  for await (const d of m.setEncoding('utf8')) { const all = (rest + (d as string)).split('\n'); rest = all.pop()!; all.forEach(line); }
  line(rest);
  if (!result) throw new Error('The answer is not complete.');
  return result;
}
const json = async <T>(m: IncomingMessage) => JSON.parse(Buffer.from(await all(m)).toString()) as T & { error?: string };
const specHeader = (spec: object) => ({ 'X-Proofsheet-Spec': Buffer.from(JSON.stringify(spec)).toString('base64') });

export class Backend {
  private running: Promise<Running> | null = null;
  constructor(private readonly program: string, private readonly data: string) {}

  private start(): Promise<Running> {
    return this.running ??= new Promise<Running>((resolve, reject) => {
      const fail = (why: string) => { this.running = null; reject(new Error(why)); };
      const token = randomBytes(32).toString('hex'), child = spawn(this.program, ['serve', this.data], { stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', err = '';
      const t = setTimeout(() => { child.kill(); fail('A part of Proofsheet did not start.'); }, 15000);
      child.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(t); fail(e.code === 'ENOENT' ? `A part of Proofsheet is missing: ${this.program}` : e.message); });
      child.on('exit', () => { clearTimeout(t); this.running = null; reject(new Error(`A part of Proofsheet stopped. ${err.trim()}`)); });
      child.stderr.setEncoding('utf8').on('data', (d: string) => { err = (err + d).slice(-2000); });
      child.stdout.setEncoding('utf8').on('data', (d: string) => {
        out += d; const i = out.indexOf('\n'); if (i < 0) return;
        clearTimeout(t);
        try { resolve({ port: (JSON.parse(out.slice(0, i)) as { port: number }).port, token, child }); } catch { child.kill(); fail('A part of Proofsheet did not start.'); }
      });
      // The token goes in here and not as an argument, where other programs could see it. Closing this pipe stops the program.
      child.stdin.on('error', () => undefined); child.stdin.write(token + '\n');
    });
  }
  private async open(method: string, path: string, headers: Record<string, string | number>): Promise<ClientRequest> {
    const r = await this.start();
    return request({ host: '127.0.0.1', port: r.port, method, path, agent: false, headers: { Authorization: 'Bearer ' + r.token, ...headers } });
  }
  private async ask(method: string, path: string, body?: Body, headers: Record<string, string> = {}): Promise<IncomingMessage> {
    const data = body instanceof Uint8Array ? Buffer.from(body.buffer, body.byteOffset, body.byteLength) : Buffer.from(body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body));
    const q = await this.open(method, path, { ...headers, 'Content-Length': data.length });
    return new Promise((f, no) => { q.on('response', f); q.on('error', no); q.end(data); });
  }
  /** Asks for JSON. Text and bytes are sent as they are, other things as JSON. */
  async call<T>(method: string, path: string, body?: Body, headers: Record<string, string> = {}): Promise<T> {
    const a = await this.ask(method, path, body, headers), j = await json<T>(a);
    if (a.statusCode !== 200) throw new Error(j.error ?? `Status ${a.statusCode}`);
    return j;
  }
  /** Asks for bytes. Null: not there. */
  async bytes(method: string, path: string, body?: Body): Promise<Uint8Array | null> {
    const a = await this.ask(method, path, body);
    if (a.statusCode === 200) return all(a);
    const j = await json<object>(a);
    if (a.statusCode === 404) return null;
    throw new Error(j.error ?? `Status ${a.statusCode}`);
  }
  /** Where a page goes, band by band: to the ET-8550, a print queue or a file. The settings are checked before. */
  async page(to: 'print' | 'queue' | 'file', spec: { width: number; height: number } & Record<string, unknown>): Promise<BackendPage> {
    await this.call('POST', `/api/${to}/check`, undefined, specHeader(spec));
    return new BackendPage(await this.open('POST', '/api/' + to, { ...specHeader(spec), 'Content-Length': 3 * spec.width * spec.height }), to !== 'file');
  }
  async tool(tool: 'nozzle-check' | 'clean', uri: string): Promise<PrintResult> {
    let sent = false;
    try { await this.start(); sent = true; return await this.call<PrintResult>('POST', '/api/printer/' + tool, { uri }); }
    catch (e) { return { state: sent ? 'unclear' : 'failed', message: (e as Error).message, details: '' }; }
  }
}

export class BackendPage {
  private readonly answer: Promise<IncomingMessage>;
  private ended = false;
  constructor(private readonly q: ClientRequest, private readonly mayPrint: boolean) {
    this.answer = new Promise((f, no) => { q.on('response', f); q.on('error', no); });
    this.answer.catch(() => undefined);
  }
  async band(rgb: Uint8Array) {
    if (this.q.destroyed) throw new Error('A part of Proofsheet stopped. Nothing was printed.');
    if (!this.q.write(rgb)) await Promise.race([new Promise(f => this.q.once('drain', f)), new Promise(f => this.q.once('close', f))]);
  }
  abort() { this.q.destroy(); }
  async finish(tell: (p: PrintProgress) => void): Promise<PrintResult> {
    const no = this.mayPrint ? 'Not printed: ' : 'Not saved: ';
    try {
      this.ended = true; this.q.end();
      const a = await this.answer;
      if (a.headers['content-type'] === 'application/x-ndjson') return await lines(a, tell);
      const j = await json<PrintResult>(a);
      return a.statusCode === 200 ? j : { state: 'failed', message: no + (j.error ?? a.statusCode), details: '' };
    } catch (e) {
      // Once the whole page was handed over, it may be on its way to the printer.
      return this.ended && this.mayPrint ? { state: 'unclear', message: 'A part of Proofsheet stopped. A page may have printed. Check the printer before trying again.', details: (e as Error).message }
        : { state: 'failed', message: no + 'a part of Proofsheet stopped.', details: (e as Error).message };
    }
  }
}
