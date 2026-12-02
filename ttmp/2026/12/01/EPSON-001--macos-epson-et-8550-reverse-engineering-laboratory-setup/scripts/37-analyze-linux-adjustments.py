#!/usr/bin/env python3
"""Check the pinned Epson Linux filter's adjustment input path, read-only."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[6]
SOURCE = ROOT / "upstream/epson-inkjet-printer-escpr2/src"


def analyze(wrapper: str, filter_source: str) -> dict[str, object]:
    result = {}
    for name in ("Brightness", "Contrast", "Saturation"):
        field = name.lower()
        checks = {
            "cups_option": bool(re.search(r'cupsGetOption\s*\(\s*"' + name + r'"', wrapper)),
            "job_attribute": bool(re.search(r'jobAttr\.' + field + r'\s*=\s*atoi\s*\(\s*' + field + r'\s*\)', filter_source)),
        }
        if not all(checks.values()):
            raise ValueError(f"missing source evidence for {name}: {checks}")
        result[name] = checks
    if not re.search(r'SetupJobAttrib\s*\(\s*&jobAttr\s*\)', filter_source):
        raise ValueError("missing job attribute handoff")
    return {"controls": result, "job_attribute_handoff": True,
            "limitation": "source input path only; downstream transform and Print Layout equivalence are not established"}


if __name__ == "__main__":
    print(json.dumps(analyze((SOURCE / "wrapper.c").read_text(), (SOURCE / "filter.c").read_text()), indent=2))
