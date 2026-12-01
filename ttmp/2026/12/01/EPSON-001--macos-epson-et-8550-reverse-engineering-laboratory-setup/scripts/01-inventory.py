#!/usr/bin/env python3
"""Read-only local inventory. No jobs, queue changes, or network probes."""
import hashlib
import json
import plistlib
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[6]
OUT = ROOT / "artifacts" / "inventory"

def run(argv):
    try:
        p = subprocess.run(argv, capture_output=True, text=True, timeout=30)
        return {"argv": argv, "returncode": p.returncode, "stdout": p.stdout, "stderr": p.stderr}
    except (OSError, subprocess.TimeoutExpired) as e:
        return {"argv": argv, "error": str(e)}

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    commands = [["sw_vers"], ["uname", "-m"], ["lpstat", "-p", "-d"], ["lpstat", "-v"],
                ["lpoptions", "-p", "EPSON_ET_8550_Series", "-l"],
                ["lpoptions", "-p", "EPSON_ET_8550_Series_2", "-l"]]
    data = {"timestamp": datetime.now(timezone.utc).isoformat(), "commands": [run(c) for c in commands]}
    data["tools"] = {n: shutil.which(n) for n in ["git", "python3", "docmgr", "cupsfilter", "ipptool", "tcpdump", "otool", "dns-sd", "brew", "uv", "tshark", "ghidra", "frida"]}
    data["applications"] = []
    for path in sorted(Path("/Applications/Epson Software").glob("*.app")):
        info = plistlib.loads((path / "Contents/Info.plist").read_bytes())
        data["applications"].append({"path": str(path), "id": info.get("CFBundleIdentifier"), "version": info.get("CFBundleShortVersionString")})
    data["ppds"] = []
    for path in sorted(Path("/etc/cups/ppd").glob("EPSON*.ppd")):
        content = path.read_bytes()
        keys = ("*NickName:", "*ModelName:", "*cupsFilter", "*PCFileName:")
        data["ppds"].append({"path": str(path), "sha256": hashlib.sha256(content).hexdigest(), "identity": [s for s in content.decode(errors="replace").splitlines() if s.startswith(keys)]})
    data["driver_files"] = []
    for path in sorted(Path("/Library/Printers/EPSON").rglob("*")):
        if path.is_file() and (path.parent.name == "MacOS" or path.suffix == ".dylib" or (path.parent.name == "A" and path.suffix == "")):
            data["driver_files"].append({"path": str(path), "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "file": run(["file", str(path)]), "dependencies": run(["otool", "-L", str(path)])})
    packages = run(["pkgutil", "--pkgs"])
    data["epson_packages"] = [run(["pkgutil", "--pkg-info", s]) for s in packages.get("stdout", "").splitlines() if "epson" in s.lower()]
    data["package_query"] = {k:v for k,v in packages.items() if k != "stdout"}
    (OUT / "host.json").write_text(json.dumps(data, indent=2) + "\n")
    print(OUT / "host.json")

if __name__ == "__main__":
    main()
