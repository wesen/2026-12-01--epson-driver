# Rules for agents in this repository

## Keep a diary (mandatory)

Every agent that does work here keeps a detailed diary **while** it works, not afterwards.
**Load the `diary` skill before the first entry. Its investigation format is mandatory**, for every
step, in every diary. The short "milestone" format is not used here.

| Who | Which diary |
|---|---|
| The main agent | The `Diary` document of the ticket it works on |
| Every subagent, also one that only reads or looks something up | Its **own** diary document in the same ticket |

Rules:

1. Each ticket has a diary under `ttmp/YYYY/MM/DD/<TICKET>--<slug>/reference/`.
   Create one with `docmgr doc add --ticket <TICKET> --doc-type reference --title "Diary"`.
2. A subagent makes its own with `--title "Diary (<what it works on>)"`. It never writes in
   another agent's diary. Whoever starts a subagent says this in its instructions and
   gives it the ticket name. If it can't write files, whoever started it makes its diary from its
   record and marks it as backfilled.
3. After each finished piece of work: commit the code, then add a step with the **hash** of that
   commit, and commit the diary. "The commit that adds this step" is not a hash.
4. Use the diary format below. Leave no section out. Write "Nothing" when there is nothing.
   Start every step with one or two paragraphs. Quote each message of the user word for word, once.
5. Never rewrite old steps. If one was wrong, say so in a new step.
6. Write down what failed, with the exact command and error. Never write down expected
   or invented results as if they happened.
7. If something is missing, **backfill** it in a new step, marked "backfilled". Use the real record
   (commits, logs, the conversation), not memory.
8. Before the diary commit: `python3 tools/check_diary.py <diary>` (with `--from N` for old diaries
   that began before this rule). It must find nothing.

Diary step format:

```
## Step N: short title

One or two paragraphs: what this step did and where it leaves the work.

### Prompt Context
**User prompt (verbatim):** "..." (first time; later "same as Step N")
**Assistant interpretation:** ...
**Inferred user intent:** ...
**Commit (code):** hash — "message"

### What I did
### Why
### What worked
### What didn't work
### What I learned
### What was tricky to build
### What warrants a second pair of eyes
### What should be done in the future
### Code review instructions
### Technical details
```

## Tickets

Work is tracked with `docmgr` under `ttmp/`. New work gets its own ticket, with a design
document before the code. Add a line with `docmgr changelog update` when a part is done.

## Writing

Plain language, short sentences, tables. A reader should understand it on the first read.

## Commits

- Commit at sensible points. One commit should be one finished step.
- Push only when the user asks for that push. The repository is public.
- Do not commit Epson's programs, color profiles, or print captures. `artifacts/` is ignored.

## Printing

- Anything sent to the printer uses ink and paper. Head cleaning only when asked.
- The Proofsheet app must never print without a click on Print.

## Where things are

| Folder | What |
|---|---|
| `tools/` | Python command-line printing tools and binq |
| `proofsheet/` | Desktop app (Electron, TypeScript, Redux) and its Go program (`backend/`). See its README |
| `proofsheet/design/` | The imported design. Keep it unchanged |
| `tests/` | Python tests: `.venv/bin/python -m pytest -q`. The app: `npm test`, `npm run e2e` in `proofsheet/` |
| `ttmp/` | Tickets, design documents and diaries |
