---
Title: macOS Epson ET-8550 reverse-engineering laboratory setup
Ticket: EPSON-001
Status: active
Topics:
    - printing
    - reverse-engineering
    - macos
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-01T14:08:24.18364-05:00
WhatFor: ""
WhenToUse: ""
---

# macOS Epson ET-8550 reverse-engineering laboratory setup

## Overview

Repository and observation tools are initialized. Native Epson and AirPrint paths are inventoried; live IPP capability query passed. Loopback mitmproxy/CUPS raw capture is verified; native capture remains blocked by a standalone pdftopdf2 crash and stalled CUPS/Preview jobs. See [setup findings](analysis/01-setup-inventory-and-experiment-roadmap.md) and [diary](reference/01-diary.md).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- printing
- reverse-engineering
- macos

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design/ - Architecture and design documents
- reference/ - Prompt packs, API contracts, context summaries
- playbooks/ - Command sequences and test procedures
- scripts/ - Temporary code and tooling
- various/ - Working notes and research
- archive/ - Deprecated or reference-only artifacts
