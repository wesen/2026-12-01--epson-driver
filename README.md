# Epson ET-8550 laboratory

Reproducible macOS driver and printing investigation. Current ticket: [EPSON-001](ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/index.md).

Start with the ticket diary and setup analysis. Investigation scripts live in the ticket `scripts/` directory. Generated local inventories and captures go in ignored `artifacts/`; commit curated findings, scripts, and hashes rather than proprietary binaries or private print jobs.

Source context: https://chatgpt.com/c/6b0b2be4-46e4-83e9-a20d-aaffcfc53a40 (planning context; protocol claims require independent verification).

## Reproduce inventory

```sh
python3 ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/01-inventory.py
```

The collector only reads host state. CUPS queries may require execution outside the agent sandbox. It records command failures rather than interpreting them as missing printers. It does not print, change queues, or install software.
