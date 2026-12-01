# Open questions

1. Why do native Epson CUPS jobs remain processing without observable filter/backend processes while a raw job succeeds through the same queue?
2. What initializes PrintParameter before pdftopdf2::DoThrowPassMode? The null dereference is reproduced; missing settings are only a hypothesis.
3. Does the Epson driver require IPP device metadata or auto-setup state that the copied PPD/AppSocket queue lacks?
4. What language does the macOS driver actually emit? No native capture exists yet.
5. Which GUI settings map to PPD options, and which require Apple print-ticket metadata? Preview exposes the native Epson panel reliably; Print Layout's custom controls remain less accessible.

Next experiment: inspect the Epson initialization path and copied queue metadata read-only, then decide whether to supply missing setup state or implement an IPP capability-emulating destination. Avoid repeated identical crashing invocations.

User priority: image printing. Epson Driver and Utilities 13.51 is now installed, with firmware OP09QA deliberately untouched. PNG job 2912 and Print Layout JPEG jobs 2914 (13.50) and 2915 (13.51) all stalled before the loopback backend; no more identical submission probes are justified.

Print Layout can load and process a known JPEG, but it binds to the registered Epson queue and does not expose the copied research queue distinctly. Registered-queue transport redirection is proven safe but both driver versions stall before reaching that transport.

Temporarily redirecting the registered queue itself did not resolve the stall: jobs 2914 under 13.50 and 2915 under 13.51 produced no AppSocket bytes. Queue identity and the 13.50-to-13.51 update are therefore not sufficient fixes. Apple Print Center also crashes while its SwiftUI job list changes during cancellation, which complicates observation but is distinct from the Epson filter failure. The next justified work is read-only inspection of the CUPS filter chain, job control files, driver logs, and Epson initialization state before building a more faithful IPP destination or testing a repaired queue registration.
