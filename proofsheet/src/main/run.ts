import { spawn } from 'node:child_process';

export interface RunResult { code: number | null; out: string; err: string; timedOut: boolean; missing: boolean }

/** Start a program with a list of arguments. Never through a shell. */
export function run(cmd: string, args: string[], o: { timeout: number; cwd?: string; onLine?: (l: string) => void; env?: Record<string, string> }): Promise<RunResult> {
  return new Promise(resolve => {
    const r: RunResult = { code: null, out: '', err: '', timedOut: false, missing: false };
    const p = spawn(cmd, args, { cwd: o.cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...o.env } });
    const t = setTimeout(() => { r.timedOut = true; p.kill(); }, o.timeout);
    let rest = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => { r.out = (r.out + d).slice(-200000); if (o.onLine) { rest += d; const l = rest.split('\n'); rest = l.pop()!; l.forEach(o.onLine); } });
    p.stderr.setEncoding('utf8').on('data', (d: string) => { r.err = (r.err + d).slice(-50000); });
    p.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(t); r.missing = e.code === 'ENOENT'; r.err += e.message; resolve(r); });
    p.on('close', code => { clearTimeout(t); r.code = code; resolve(r); });
  });
}
