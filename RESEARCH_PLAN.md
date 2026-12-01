# Research plan

The original plan and survey are preserved verbatim in [research/sources](research/sources/README.md). Their claims are research leads until verified against source, captures, or measurements.

1. **Laboratory foundation:** Git/docmgr, pinned source references, locked Python environment, native/AirPrint inventory, live capabilities. Established; exhaustive ICC/resource inventory remains.
2. **Capture infrastructure:** Implemented and tested loopback TCP fallback through mitmproxy. CUPS raw transport verified. Native Epson rendering currently stalls; standalone pdftopdf2 crashes even on a valid PDF. Resolve this before batching.
3. **Native baseline:** Capture three identical deterministic jobs, record job settings and input hashes, identify actual printer language. Do not assume ESC/P-R2 from filter naming.
4. **Settings experiments:** Media, quality, source, geometry, borderless and color modes; one variable at a time, then interactions. Record unsupported controls explicitly.
5. **Protocol tools:** Lossless byte preservation and command boundaries first; decoding, diffing, raster extraction and RHV2 experiments later.
6. **Driver/ICC research:** Static analysis of initialization and serializers; profile/media associations. Dynamic instrumentation only where permitted.
7. **Later research:** Read-only CROM/firmware investigation, independently reproduced sparse ESC/P2 experiments, nozzle models, media characterization, and independent RIP.

Maintain the detailed chronological diary in EPSON-001. Only capture-only experiments are in the current implementation scope; no physical print, firmware, EEPROM, or maintenance operations.
