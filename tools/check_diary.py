#!/usr/bin/env python3
"""Check diaries against the format of the diary skill (investigation entry). See AGENTS.md.

    python3 tools/check_diary.py [--from N] DIARY.md ...

Every step needs: a title, text before the first heading, the four prompt lines, all ten sections in
order with something in each, and a commit hash (or "none"), here or in a later backfill step.
"""
import argparse, re, sys

PROMPT = ['User prompt (verbatim):', 'Assistant interpretation:', 'Inferred user intent:', 'Commit (code):']
SECTIONS = ['Prompt Context', 'What I did', 'Why', 'What worked', "What didn't work", 'What I learned', 'What was tricky to build',
            'What warrants a second pair of eyes', 'What should be done in the future', 'Code review instructions', 'Technical details']
HASH = re.compile(r'\b[0-9a-f]{7,40}\b')


def problems(text, first):
    """(step, problem) pairs."""
    text = re.sub(r'^(`{3,}).*?^\1', '', text, flags=re.M | re.S)        # examples are not steps
    parts = re.split(r'^## Step (\w+): ?(.*)$', text, flags=re.M)[1:]
    steps = [(parts[i], parts[i + 1], parts[i + 2]) for i in range(0, len(parts), 3)]
    later = {m[1] for m in re.finditer(r'^\| (?:Step )?(\w+) \|.*\b[0-9a-f]{7,40}\b', text, flags=re.M)}   # backfill tables
    for n, title, body in steps:
        if int(re.sub(r'\D', '', n) or 0) < first:
            continue
        if not title.strip():
            yield n, 'no title'
        if not body.split('\n### ')[0].strip():
            yield n, 'no text before the first heading'
        found = re.findall(r'^### (.+?)\s*$', body, flags=re.M)
        for s in SECTIONS:
            if s not in found:
                yield n, f'no section "{s}"'
            elif not re.search(rf'^### {re.escape(s)}\s*\n+(?!#)\S', body, flags=re.M):
                yield n, f'section "{s}" is empty'
        if [s for s in found if s in SECTIONS] != [s for s in SECTIONS if s in found]:
            yield n, 'sections in another order'
        for p in PROMPT:
            if f'**{p}**' not in body and f'**{p.replace("prompt ", "prompts ")}**' not in body:
                yield n, f'no line "{p}"'
        m = re.search(r'\*\*Commit \(code\):\*\*(.*?)(?:\n\n|\Z)', body, flags=re.S)
        if m and not HASH.search(m[1]) and not re.search(r'\bnone\b', m[1], re.I) and n not in later:
            yield n, 'no commit hash'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='first', type=int, default=0)
    ap.add_argument('diary', nargs='+')
    a, bad = ap.parse_args(), 0
    for d in a.diary:
        text = open(d, encoding='utf-8').read()
        for n, p in problems(text, a.first):
            bad += 1
            print(f'{d}: Step {n}: {p}')
        print(f'{d}: {len(re.findall(r"^## Step ", text, flags=re.M))} steps')
    sys.exit(bool(bad))


main()
