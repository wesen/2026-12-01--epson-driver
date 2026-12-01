# Open questions

1. Why is the print-setting dictionary invalid when `rastertoescpII` performs its first lookup, `CopyMode`? The crash offset now proves the failing lookup; it does not yet distinguish a null dictionary from another malformed CoreFoundation object.
2. What initializes PrintParameter before pdftopdf2::DoThrowPassMode? The null dereference is reproduced; missing settings are only a hypothesis.
3. Does the Epson driver require IPP device metadata or auto-setup state that the copied PPD/AppSocket queue lacks?
4. What language does the macOS driver actually emit? No native capture exists yet.
5. Which GUI settings map to PPD options, and which require Apple print-ticket metadata? Preview exposes the native Epson panel reliably; Print Layout's custom controls remain less accessible.

Next experiment: inspect the Epson initialization path and copied queue metadata read-only, then decide whether to supply missing setup state or implement an IPP capability-emulating destination. Avoid repeated identical crashing invocations.

User priority: image printing. Epson Driver and Utilities 13.51 is now installed, with firmware OP09QA deliberately untouched. PNG job 2912 and Print Layout JPEG jobs 2914 (13.50) and 2915 (13.51) all stalled before the loopback backend; no more identical submission probes are justified.

Driverless control: RGB PNG job 2918 completed successfully through `EPSON_ET_8550_Series_2`, the existing AirPrint queue. This is the current practical image-printing route. It does not repair Epson Print Layout's vendor-filter path or prove application-level color-management behavior.

Stub capture narrows question 1: job 2921 proves `pdftopdf2` and Apple's `cgpdftoraster` produce a complete, parseable 720-dpi RGB CUPS raster stream. The captured CUPS option string has no `CopyMode` token even though it contains Epson media, source, quality, color-profile, page-geometry, and Apple copy settings. Static framework analysis resolves the producer: `EPConvertManager.framework` synthesizes a typed, signed-64-bit `CopyMode` from the wider CUPS printing-data dictionary. The remaining question is why that framework-to-raster-filter handoff supplies an object that crashes before the raster filter can read the value.

Print Layout can load and process a known JPEG, but it binds to the registered Epson queue and does not expose the copied research queue distinctly. Registered-queue transport redirection is proven safe but both driver versions stall before reaching that transport.

Temporarily redirecting the registered queue itself did not resolve the stall: jobs 2914 under 13.50 and 2915 under 13.51 produced no AppSocket bytes. Jobs 2916 and 2917 now identify the direct cause: `rastertoescpII` 13.51 crashes while reading skip-page settings before it emits output. Apple Print Center's separate SwiftUI crash complicates observation but does not cause the filter failure. The skip-page keys are now enumerated: `CopyMode` first, followed by `PageNumber`, `Collate` or `AutoCut`, `PMCopies`, and `PMCopyCollate`. Epson's dormant `EPpdftopdfDebug` hook only records and replays argument arrays, so it is not a route to the generated dictionary. The next justified repair work is a comparison with safely available historical job metadata or a fresh vendor-queue registration test. A more faithful transport emulator will not help until this filter crash is fixed or bypassed.
