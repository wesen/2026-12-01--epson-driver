# Proofsheet workspace

Files from this session.

## prototype/
- `index.html`: the working Proofsheet print prototype (Print, Arrange, Test Strip, History). One self-contained file: open it in a browser.
- `index.v1.html`: the earlier version, before scale-to-fit was added to Arrange.
- `shots/`: screenshots from the headless-browser test runs.

## concept-canvas/
- The design-canvas sources for the first concept ("Epson Print Layout, but good"):
  `canvas.json` plus one `.dc.html` file per artboard (Main, Arrange, Proof, TestStrip, Presets, History).
  They need the canvas viewer to render; they're included for reference.

## tests/
- `test_proto.py`: Playwright walkthrough of all four modules at 1440, 1000, 720 and 400 px wide.
- `test_arr.py`: checks the Arrange sizing controls.
- `dbg.py`: a small debug script used while testing.

The tests point at `/home/claude/proto/index.html` and `/usr/bin/google-chrome`; change those paths to run them elsewhere.

Printer limits, paper data, lot numbers, ink levels and the sample photos are made-up examples.
