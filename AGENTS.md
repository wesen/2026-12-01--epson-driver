# Rules for agents in this repository

## Keep a diary (mandatory)

Every agent that does work here keeps a detailed diary **while** it works, not afterwards.

| Who | Which diary |
|---|---|
| The main agent | The `Diary` document of the ticket it works on |
| Every subagent | Its **own** diary document in the same ticket |

Rules:

1. Each ticket has a diary under `ttmp/YYYY/MM/DD/<TICKET>--<slug>/reference/`.
   Create one with `docmgr doc add --ticket <TICKET> --doc-type reference --title "Diary"`.
2. A subagent makes its own with `--title "Diary (<what it works on>)"`. It never writes in
   another agent's diary. Whoever starts a subagent says this in its instructions and
   gives it the ticket name.
3. Add a step after each finished piece of work, and before or together with the commit.
4. Use the diary format below. Leave no section out. Write "Nothing" when there is nothing.
5. Never rewrite old steps. If one was wrong, say so in a new step.
6. Write down what failed, with the exact command and error. Never write down expected
   or invented results as if they happened.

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
| `proofsheet/` | Desktop app (Electron, TypeScript, Redux) |
| `proofsheet/design/` | The imported design. Keep it unchanged |
| `tests/` | Python tests: `.venv/bin/python -m pytest -q` |
| `ttmp/` | Tickets, design documents and diaries |
