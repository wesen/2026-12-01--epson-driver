#!/bin/zsh
# Capture a CUPS raster/options baseline using a temporary PPD and loopback queue.
# This never invokes the Epson raster executable and never contacts the printer.
set -euo pipefail

QUEUE="ET8550_Raster_Capture_Probe"
URI="socket://127.0.0.1:9"
SOURCE_PPD="/etc/cups/ppd/EPSON_ET_8550_Series.ppd"
REPO_ROOT=${0:A:h:h:h:h:h:h:h}
STUB="$REPO_ROOT/artifacts/stubs/rastertoescpII-stub"

usage() {
  print -u2 "usage: $0 <input-image-or-document> <evidence-directory> [OPTION=VALUE ...]"
  exit 64
}
(( $# >= 2 )) || usage
INPUT="$1"
EVIDENCE="$2"
shift 2
[[ -f "$INPUT" && -f "$SOURCE_PPD" ]] || { print -u2 "missing input or source PPD"; exit 66; }
mkdir -p "$EVIDENCE"

cleanup() {
  local configured
  configured="$(lpstat -v "$QUEUE" 2>&1 || true)"
  print -r -- "$configured" > "$EVIDENCE/queue-before-cleanup.txt"
  if [[ "$configured" == *"$URI"* ]]; then
    lpadmin -x "$QUEUE"
    print -r -- "removed $QUEUE after confirming $URI" > "$EVIDENCE/cleanup.txt"
  else
    print -u2 "refusing to remove $QUEUE: loopback URI was not confirmed"
    print -r -- "refused removal: loopback URI was not confirmed" > "$EVIDENCE/cleanup.txt"
  fi
}
trap cleanup EXIT

/bin/zsh "$REPO_ROOT/ttmp/2026/12/01/EPSON-001--macos-epson-et-8550-reverse-engineering-laboratory-setup/scripts/13-build-raster-filter-stub.sh" > "$EVIDENCE/stub-build.txt"
[[ -x "$STUB" ]] || { print -u2 "stub build did not create $STUB"; exit 1; }
CUSTOM_PPD="$EVIDENCE/ET8550-capture.ppd"
python3 - "$SOURCE_PPD" "$CUSTOM_PPD" "$STUB" <<'PY'
import sys
source, target, stub = sys.argv[1:]
old = 'application/vnd.cups-raster 0 /Library/Printers/EPSON/InkjetPrinter2/Filter/rastertoescpII.app/Contents/MacOS/rastertoescpII'
data = open(source, encoding='latin-1').read()
if data.count(old) != 1:
    raise SystemExit(f'expected exactly one Epson raster filter record, found {data.count(old)}')
open(target, 'w', encoding='latin-1').write(data.replace(old, f'application/vnd.cups-raster 0 {stub}'))
PY
grep -F -- "application/vnd.cups-raster 0 $STUB" "$CUSTOM_PPD" > "$EVIDENCE/custom-filter.txt"

if lpstat -v "$QUEUE" >/dev/null 2>&1; then
  existing="$(lpstat -v "$QUEUE")"
  [[ "$existing" == *"$URI"* ]] || { print -u2 "refusing to reuse non-loopback queue"; exit 1; }
  lpadmin -x "$QUEUE"
fi
before=$(find /private/tmp/epson-raster-stub -type d -name 'job-*' -maxdepth 2 -print 2>/dev/null | sort || true)
print -r -- "$before" > "$EVIDENCE/captures-before.txt"
lpadmin -p "$QUEUE" -E -v "$URI" -P "$CUSTOM_PPD"
lpstat -v "$QUEUE" > "$EVIDENCE/queue-created.txt"
grep -F -- "$URI" "$EVIDENCE/queue-created.txt" >/dev/null
lp_args=(lp -d "$QUEUE" -t "ET-8550 raster baseline capture")
for setting in "$@"; do
  lp_args+=(-o "$setting")
done
lp_args+=("$INPUT")
"${lp_args[@]}" > "$EVIDENCE/submission.txt"
sleep 8
lpstat -W all -o "$QUEUE" > "$EVIDENCE/jobs.txt" || true
after=$(find /private/tmp/epson-raster-stub -type d -name 'job-*' -maxdepth 2 -print 2>/dev/null | sort || true)
print -r -- "$after" > "$EVIDENCE/captures-after.txt"
capture=$(comm -13 "$EVIDENCE/captures-before.txt" "$EVIDENCE/captures-after.txt" | tail -1)
[[ -n "$capture" && -d "$capture" ]] || { print -u2 "no new raster capture found"; exit 1; }
cp -R "$capture" "$EVIDENCE/raster-capture"
print -r -- "captured=$capture" > "$EVIDENCE/result.txt"
