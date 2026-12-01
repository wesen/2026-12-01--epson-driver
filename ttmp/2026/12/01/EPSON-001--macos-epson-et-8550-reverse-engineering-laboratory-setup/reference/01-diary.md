---
Title: Diary
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-01T14:08:24.241481-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Record reproducible setup, observations, failures, and next experiments for the macOS ET-8550 laboratory.

## Step 1: Bootstrap repository and verify Computer Use

Initialized Git and docmgr in the empty workspace, created EPSON-001, and connected Computer Use. Opened the installed Epson Print Layout and verified its ET-8550 settings panel visually. Created a read-only inventory collector before deeper investigation.

### Prompt Context

**User prompt (verbatim):** "init git, setup computer use, use docmgr to initialize the repo, then explore how far you get with the setup, commit at appropriate intervals, keep scripts in the repo, keep a detailed diary as you work (see skills for docmgr and diary)"

**Assistant interpretation:** Establish a reproducible laboratory and explore the available host/printer tools, committing milestones and detailed evidence.

**Inferred user intent:** Make the earlier research plan actionable on this Mac.

### What I did
- Read docmgr, diary, and Git commit skills. Checked ancestor AGENTS.md locations; none found.
- Ran `git init`, `docmgr init --seed-vocabulary`, created ticket, diary, analysis, and vocabulary.
- Called `cua.getState()` then opened Epson Print Layout by installed application path.
- Created `scripts/01-inventory.py` and README.

### Why
- Establish traceability before collecting results or changing the printing setup.

### What worked
- Computer Use discovers native apps and Chrome; screenshot confirms Print Layout selected EPSON ET-8550 Series.
- Elevated read-only CUPS query shows two ET-8550 queues with the same DNS-SD UUID.

### What didn’t work
- `git init`: `.git: Operation not permitted`; reran with sandbox escalation successfully.
- `lpstat -p -d` and `lpstat -v`: `lpstat: Bad file descriptor`; outside-sandbox rerun succeeds. Initial “no system default destination” was a sandbox artifact.
- `docmgr status --summary-only`: `Error: root directory does not exist: /Users/manuel/code/wesen/2026-12-01--epson-driver/ttmp`; initialization resolves this.
- Conversation retrieval with maxOutputCharsPerItem 24000 failed: `Too big: expected number to be <=20000`; retried at 20000. Retrieved prose contains rendering placeholders and is not a verified protocol specification.

### What I learned
- Epson applications, drivers, Wireshark, and Hopper are already installed. The default queue is Brother, not Epson.
- Print Layout exposes almost no controls in accessibility text; screenshot-based coordinate interaction is needed.

### What was tricky to build
- Sandbox CUPS failures resembled an unconfigured print system. Comparing elevated read-only queries prevented that false conclusion.

### What warrants a second pair of eyes
- Installed printer support does not prove the printer is currently reachable or that its native protocol is ESC/P-R2.

### What should be done in the future
- Identify queue filter chains and query advertised printer capabilities.

### Code review instructions
- Review inventory collector command list and output exclusion rules. Run it and inspect return codes in artifacts/inventory/host.json.

### Technical details
- Print Layout screenshot: Premium Presentation Pape… media, US Letter, Rear Paper Feeder - Standard, High quality, Landscape, Scale to Fit, Printer Manages Color, Adobe RGB. No image loaded and no print submitted.
