/** The cards that show what happens with each page. */
import { useEffect, useState } from 'react';
import type { PrintProgress } from '@shared/ipc';
import { useAct, useApp } from '../store';
import { jobsActions, type Job } from '../store/slices/live';
import { uiActions } from '../store/slices/ui';
import { cancelJob } from '../store/thunks/print';

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const amount = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

/** What the printer says about itself, in plain words. Only what the user should know. */
const WORDS: [string, string][] = [
  ['media-empty', 'The printer is out of paper.'], ['media-needed', 'The printer wants paper. Load it, and press its start button.'], ['media-jam', 'Paper is jammed in the printer.'], ['media-low', 'The paper is running low.'],
  ['cover-open', 'A cover of the printer is open.'], ['door-open', 'A cover of the printer is open.'], ['marker-supply-empty', 'An ink tank is empty.'], ['marker-supply-low', 'An ink tank is low.'], ['marker-waste-full', 'The box for used ink is full.'],
  ['output-area-full', 'The output tray is full.'], ['paused', 'The printer is paused.'], ['stopped', 'The printer has stopped. Look at its screen.']
];
export const say = (reasons: string[]) => [...new Set(reasons.flatMap(r => WORDS.filter(([k]) => r.startsWith(k)).map(([, t]) => t)))];
export const STATES: Record<string, string> = { pending: 'Waiting its turn', 'pending-held': 'The printer is holding the job', 'processing-stopped': 'The printer has stopped. Look at its screen', processing: 'Printing' };

type Look = 'done' | 'now' | 'next';
const Step = ({ look, text, part }: { look: Look; text: string; part?: number }) => <li data-look={look}><i aria-hidden="true">{look === 'done' ? '✓' : look === 'now' ? '●' : '○'}</i><span>{text}{part !== undefined ? <span className="bar" role="progressbar" aria-valuenow={Math.round(part * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={text}><i style={{ width: `${part * 100}%` }} /></span> : null}</span></li>;

function printing(p: PrintProgress | null, copies: number) {
  const pages = !p || p.pages < 1 ? '' : copies > 1 ? ` · ${p.pages} of ${copies} pages printed` : ' · page printed';
  if (p?.step !== 'print') return 'Print' + pages;      // the first copies come out while the others are being sent
  return `${STATES[p.state] ?? 'Printing'}${pages}${p.job ? ` · printer job ${p.job}` : ''}`;
}
function Steps({ j, now }: { j: Job; now: number }) {
  const p = j.progress, at = j.phase === 'rendering' ? 0 : !p || p.step === 'check' ? 1 : p.step === 'send' ? 2 : 3, look = (n: number): Look => (at > n ? 'done' : at === n ? 'now' : 'next');
  const page = <Step look={look(0)} text={at > 0 ? 'Page made' : `Making the page · ${Math.round(j.part * 100)}%`} part={at === 0 ? j.part : undefined} />;
  if (j.to !== 'printer') return <ol className="steps">{page}<Step look={at > 0 ? 'now' : 'next'} text={j.to === 'file' ? 'Saving the file' : j.to === 'test' ? 'Building the job. Nothing is printed' : 'Handing it to the print queue'} /></ol>;
  const left = j.last !== null && at > 0 ? j.last - (now - j.from) / 1000 : null;
  return <>
    <ol className="steps">{page}
      <Step look={look(1)} text={at > 1 ? 'Printer is ready' : at === 1 ? 'Asking the printer if it is ready' : 'Check the printer'} />
      <Step look={look(2)} text={at > 2 ? `Sent · ${amount(p!.total)}` : at === 2 ? `Sending · ${amount(p!.sent)} of ${amount(p!.total)}` : 'Send'} part={at === 2 && p!.total ? p!.sent / p!.total : undefined} />
      <Step look={look(3)} text={printing(p, j.copies)} />
    </ol>
    {p && say(p.reasons).map(t => <span key={t} className="warn">{t}</span>)}
    {left !== null ? <span className="mut">{left > 5 ? `About ${left >= 90 ? Math.round(left / 60) + ' minutes' : Math.ceil(left / 5) * 5 + ' seconds'} left, going by the last sheet like this` : 'Should be done soon, going by the last sheet like this'}</span> : null}
  </>;
}

function Card({ j }: { j: Job }) {
  const act = useAct(), running = j.phase === 'rendering' || j.phase === 'sending', [now, tick] = useState(() => Date.now());
  useEffect(() => { if (!running) return; const t = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(t); }, [running]);
  const time = Math.max(0, (running ? now : j.until) - j.from) / 1000;
  // Until the page is handed over, the app can stop everywhere. After that only the direct printer can be asked to.
  const stop = running && (j.phase === 'rendering' || !!j.direct);
  return <div className="job" data-phase={j.phase} data-step={j.phase === 'sending' ? j.progress?.step ?? '' : ''}>
    <div className="jobt"><b>{j.title}</b><span className="mut" aria-hidden="true" title="Time since you clicked Print">{clock(time)}</span>{stop ? <button className="btn" data-cancel disabled={j.canceling} aria-label={`Cancel ${j.title}`} onClick={() => void act(cancelJob(j.id))}>{j.canceling ? 'Canceling…' : 'Cancel'}</button> : running ? null : <button className="ib" aria-label="Close" onClick={() => act(jobsActions.dismissed(j.id))}>×</button>}</div>
    {running ? <Steps j={j} now={now} /> : <span role="status" className={j.phase === 'done' ? 'ok' : j.phase === 'failed' ? 'err' : 'warn'}>{j.message}</span>}
    {j.direct && (j.phase === 'unclear' || j.phase === 'failed') ? <div><button className="btn" onClick={() => act(uiActions.dialogOpened({ kind: 'printer-jobs', printer: j.direct! }))}>Waiting jobs…</button></div> : null}
    {j.details ? <details><summary className="mut">Details</summary><pre>{j.details}</pre></details> : null}
  </div>;
}
export function Jobs() { const jobs = useApp(s => s.jobs); return jobs.length ? <div className="jobs" role="region" aria-label="Prints">{jobs.map(j => <Card key={j.id} j={j} />)}</div> : null; }
