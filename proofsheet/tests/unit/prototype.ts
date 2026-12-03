/** Runs the pure functions of the imported prototype, to compare them with ours. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadPrototype(): any {
  const html = readFileSync(resolve(__dirname, '../../design/prototype/index.html'), 'utf8');
  const script = html.slice(html.indexOf('<script>\n{') + 10, html.lastIndexOf('</script>'));
  const until = script.indexOf('/* ---------- UI helpers');
  const between = (a: string, b: string) => script.slice(script.indexOf(a), script.indexOf(b));
  const code = script.slice(0, until)
    + between('function pack(', 'function leftArrange')
    + between('function stripPatches', 'function leftStrip')
    + '\nS = seed(); SAMPLES.forEach(c => { IMG[c.id] = { id: c.id, name: c.name, px: c.px, own: c.own }; ORDER.push(c.id); }); S = seed();'
    + '\nreturn { S, IMG, ORDER, PAPERS, MEDIA, PRINTERS, layoutOf, fitBox, ppiOf, validate, pack, arrangeResult, stripLayout, stripPatches, process, newSheet, gridL };';
  return new Function('document', 'localStorage', code)({ querySelector: () => null }, {});
}
