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
RelatedFiles:
    - Path: repo://README.md
      Note: Repository entry point
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/01-inventory.py
      Note: Host inventory collector
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/02-offline-filter-probe.py
      Note: Offline capture probe and known crash
    - Path: repo://ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/03-query-printer.py
      Note: Bounded live discovery and attributes query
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

## Step 2: Inventory the native pipeline and test capture feasibility

The first milestone was committed as `f854577` (Initialize Epson laboratory, docmgr ticket, diary, and inventory collector). A host-access inventory distinguished native Epson and AirPrint queues, collected versions and hashes, and exposed the CUPS options. Bonjour and IPP confirmed the printer is reachable.

The offline filter experiment hit a reproducible Epson initialization crash. The user supplied both corresponding crash reports, which let us identify the failing symbol and distinguish the failure from sandbox restrictions. The probe now lists filters by default; reproducing execution requires `--execute`.

### Prompt Context

**User prompt (verbatim):** (see Step 1). The user additionally supplied two pdftopdf2 crash reports without further textual instructions.

**Assistant interpretation:** Incorporate the reports into the ongoing setup investigation and explain the failure.

**Inferred user intent:** Understand the crash dialogs caused by the setup probes and retain useful evidence.

**Commit (code):** e30a845650494dcfa3e9b2efd5c2313607a10d76 — "Document Epson pipeline, live capabilities, and offline filter crash"

### What I did
- Reran the read-only inventory outside the sandbox; collected 137 binary/library entries, app versions, PPD hashes, and CUPS options.
- Wrote `02-offline-filter-probe.py`; resolved the three-stage native chain and executed it twice, once inside and once outside the sandbox.
- Resolved Bonjour with `dns-sd -L 'EPSON ET-8550 Series' _ipps._tcp local.`; stopped the discovery process after receiving its answer.
- Queried `ipptool -T 10 -tv ipp://EPSON5ADBED.local.:631/ipp/print /usr/share/cups/ipptool/get-printer-attributes.test`; PASS.
- Added bounded discovery/query script, curated baseline, setup analysis, and local copies of user crash evidence.

### Why
- Establish which driver path experiments exercise and whether offline native output can be obtained before building a capture queue.

### What worked
- Native and AirPrint paths have distinct PPDs. IPP returned model, idle state, formats, resolutions, and media capabilities.
- `cupsfilter --list-filters` works and identifies pdftopdf2 → cgpdftoraster → rastertoescpII.
- Computer Use screenshot shows Print Layout’s ET-8550 controls.

### What didn’t work
- `cupsfilter --help`: `cupsfilter: Unknown option “-”.` The tool still emitted its usage; used the displayed options.
- Initial Bonjour query: `DNSServiceResolve failed -65563 (Service Not Running)`; outside-sandbox retry resolves successfully.
- Offline filter: `pdftopdf2 ... crashed on signal 11`, `rastertoescpII ... stopped with status 148`, `cgpdftoraster ... stopped with status 3`, and zero output bytes. Same outcome outside the sandbox.
- GUI color-dropdown coordinate click produced no visible change; individual control interaction remains unverified.

### What I learned
- Both supplied crash reports show pdftopdf2 13.50 ARM64 null access at 0x20 in PrintParameter::GetPrintModeManager, called during CPDFtoPDF initialization.
- Driver presence and valid filter planning are insufficient to guarantee standalone filter execution. Required macOS job metadata may be missing; this remains a hypothesis.
- lpoptions can emit an error on stderr while returning zero; inventory consumers must inspect both.

### What was tricky to build
- The original offline probe reported its subprocess failure in JSON but exited successfully itself. It now exits nonzero for failed/empty execution and defaults to plan-only to avoid repeated crash dialogs.
- GUI accessibility does not enumerate Print Layout’s custom controls. Screenshots provide evidence, but coordinate clicks need state-change verification.

### What warrants a second pair of eyes
- Review the capture architecture before any queued experiments. No successful native output was captured, and no exact protocol has been identified.
- Avoid interpreting the PPD’s generic ink labels as this model’s ink configuration.

### What should be done in the future
- Determine required Epson print parameters, build a capture-only destination, and validate GUI control interactions with a deterministic fixture.

### Code review instructions
- Review scripts 01–03, the setup analysis, and host-baseline.json. Run script 02 without flags for a non-crashing filter plan.
- Inspect ignored artifacts/inventory/printer-attributes.txt for the successful IPP query and artifacts/offline-filter for the failed capture metadata.
- Run `docmgr doctor --ticket EPSON-001 --stale-after 30` and Python syntax compilation.

### Technical details
- PDF fixture SHA256: 952d120bdee70d923a41af4f444f7f8318d8e858e1ce1984d6c8f545b03f138d.
- Native PPD SHA256: b95c6427b35723301ed6fb7fab7f2b03a017a6914fba91afac228de400e31053.
- No printer jobs, queue modifications, firmware updates, or new software installation occurred.

### Milestone validation
- `docmgr doctor --ticket EPSON-001 --stale-after 30`: all checks passed.
- `python3 -m compileall -q .../scripts`: passed.
- `git diff --check`: passed.
- Final plan-only offline probe returned zero and listed the expected filters without executing them. Script 03 was syntax-checked; its underlying Bonjour and IPP commands were exercised individually, not through the wrapper.
- User reiterated: "commit at appropriate intervals and keep a detailed diary as you work, according to the format in the diary skill". Continued the same milestone and recorded its commit hash here.

## Step 3: Pin research sources and establish a mitmproxy capture-only path

Added escpr2-tools and the experimental Gutenprint revision as Git submodules, installed a locked Python 3.12 research environment, and implemented the plan's TCP fallback. The new service sends data exclusively between loopback listeners and stores binary captures plus mitmproxy flows. Real Epson-driver compatibility remains to be tested.

The user supplied the complete setup plan and existing-research survey as attachment files. Copied both verbatim into research/sources and verified matching SHA256 hashes, removing the need to retrieve or regenerate the ChatGPT material.

### Prompt Context

**User prompt (verbatim):** "ok, use git submodules as appropriate. "

**Additional user prompt (verbatim):** "can you access your own transcript to save the two resources I gave you to disk without having to repeat yourself?"

**Assistant interpretation:** Continue the agreed capture setup, pin useful upstream projects, and preserve the supplied sources directly.

**Inferred user intent:** Build a reproducible research workspace that retains the original context and avoids repeated retrieval.

### What I did
- Read both supplied source documents, including the offline capture fallback and later protocol/firmware/ink-control milestones; saved exact copies with provenance hashes.
- Added upstream/escpr2-tools at b93bf6a070e3f8030c95334f666981f3d000abeb and upstream/gutenprint at ef2690a47e495c48bf6b61843d262f7e10f348e3.
- Inspected upstream proxy.py, tests, dependency metadata, and Gutenprint printraw.c.
- Created pyproject.toml and uv.lock; installed mitmproxy 12.3.1 on Python 3.12.11.
- Implemented tools/capture_only.py and process-level capture tests.

### Why
- Upstream's proxy modifies and forwards jobs; capture-only behavior needs a separate implementation.
- The installed macOS driver may work through CUPS despite the standalone filter crash. A loopback-only sink makes that experiment possible without a physical destination.

### What worked
- Two synthetic streams survived the real mitmproxy process exactly, including NUL, ESC, and every byte value. Saved flows independently reconstructed both payloads.
- Reusing an output directory is rejected, protecting prior captures.
- Seven upstream tests and two local tests passed.
- Both source copies match their input attachment SHA256 values.

### What didn't work
- Task-reader response remained truncated; in-app ChatGPT browser was logged out. Chrome attachment returned: `Browser attachment requires a network policy. Update the Codex desktop app to the latest version and retry.` The supplied files resolved the context gap.
- `git submodule add -b msg-20250719 ...`: `fatal: 'origin/msg-20250719' is not a commit and a branch 'msg-20250719' cannot be created from it`. Inspection showed msg-20250719 is a tag; checked it out detached and registered the existing clone.
- Initial uv query: `failed to open file /Users/manuel/.cache/uv/sdists-v6/.git: Operation not permitted (os error 1)`. Used project-local UV_CACHE_DIR.
- Sandboxed uv sync failed with DNS resolution error for pypi.org; approved host-access retry succeeded.
- Initial integration test: `PermissionError: [Errno 1] Operation not permitted` on loopback bind. Approved host-access rerun passed.

### What I learned
- Upstream proxy has hard-coded IPP version checks and mutates Linux Send-Document payloads. It is not a generic, lossless, capture-only proxy.
- Gutenprint's referenced revision is a tag, and printraw.c explicitly handles five raw channels.
- TCP EOF identifies transport completion only; it must not be labelled a verified printer job.

### What was tricky to build
- Mitmproxy and the sink need distinct ports and graceful shutdown to flush flow evidence. The sink uses an OS-assigned loopback port; mitmproxy exposes only a fixed loopback listener.
- Evidence paths are unique per run and capture; failed streams remain partial rather than appearing successful.

### What warrants a second pair of eyes
- Native Epson driver compatibility with AppSocket is unverified. This fallback does not implement IPP capabilities or job state.
- Synthetic tests prove byte preservation, not correct interpretation or successful physical output.

### What should be done in the future
- Create a separate native-driver capture queue and submit a deterministic fixture through normal CUPS.
- If native filtering still fails, inspect required macOS print parameters before more crash-producing probes.
- Expand to an IPP virtual printer only if transport compatibility requires it.

### Code review instructions
- Start with tools/capture_only.py and tests/test_capture_only.py; verify both network addresses are loopback.
- Run the two test commands in tools/README.md and inspect .gitmodules/gitlinks.
- Check source provenance in research/sources/README.md.

### Technical details
- Listener: 127.0.0.1:19100. Sink: 127.0.0.1 on a dynamic port. No physical upstream parameter.
- Capture idle timeout 30 seconds; per-connection limit 256 MiB; generated config/captures are ignored.
- Upstream tests emitted two pyasn1/ldap3 deprecation warnings but passed.
