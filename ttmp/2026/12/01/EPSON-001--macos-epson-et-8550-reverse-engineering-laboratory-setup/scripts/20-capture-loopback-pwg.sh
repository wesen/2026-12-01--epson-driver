#!/bin/zsh
# Capture Apple rastertopwg output through a local TCP sink; never contacts Epson.
set -euo pipefail

QUEUE="ET8550_PWG_Capture_Probe"
PORT=19101
URI="socket://127.0.0.1:$PORT"
SOURCE_PPD="/etc/cups/ppd/EPSON_ET_8550_Series.ppd"
FILTER="/usr/libexec/cups/filter/rastertopwg"
REPO_ROOT=${0:A:h:h:h:h:h:h:h}

usage() {
  print -u2 "usage: $0 <input-image-or-document> <evidence-directory> [OPTION=VALUE ...]"
  exit 64
}
(( $# >= 2 )) || usage
INPUT="$1"
EVIDENCE="$2"
shift 2
[[ -f "$INPUT" && -f "$SOURCE_PPD" && -x "$FILTER" ]] || { print -u2 "missing input, PPD, or trusted system filter"; exit 66; }
mkdir -p "$EVIDENCE"
TRANSPORT="$EVIDENCE/transport"

listener_pid=""
cleanup() {
  local configured
  if [[ -n "$listener_pid" ]]; then
    kill -TERM "$listener_pid" 2>/dev/null || true
    wait "$listener_pid" 2>/dev/null || true
  fi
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

CUSTOM_PPD="$EVIDENCE/ET8550-pwg-capture.ppd"
python3 - "$SOURCE_PPD" "$CUSTOM_PPD" "$FILTER" <<'PY'
import sys
source, target, replacement = sys.argv[1:]
old = 'application/vnd.cups-raster 0 /Library/Printers/EPSON/InkjetPrinter2/Filter/rastertoescpII.app/Contents/MacOS/rastertoescpII'
data = open(source, encoding='latin-1').read()
if data.count(old) != 1:
    raise SystemExit(f'expected exactly one Epson raster filter record, found {data.count(old)}')
open(target, 'w', encoding='latin-1').write(data.replace(old, f'application/vnd.cups-raster 0 {replacement}'))
PY
grep -F -- "application/vnd.cups-raster 0 $FILTER" "$CUSTOM_PPD" > "$EVIDENCE/custom-filter.txt"

uv run python "$REPO_ROOT/tools/capture_only.py" --output "$TRANSPORT" --port "$PORT" > "$EVIDENCE/listener.log" 2>&1 &
listener_pid=$!
for _ in {1..100}; do
  [[ -f "$TRANSPORT/session.json" ]] && break
  sleep 0.1
done
[[ -f "$TRANSPORT/session.json" ]] || { print -u2 "capture listener did not start"; exit 1; }
grep -F -- "\"physical_destination\": null" "$TRANSPORT/session.json" > "$EVIDENCE/listener-safety.txt"

if lpstat -v "$QUEUE" >/dev/null 2>&1; then
  existing="$(lpstat -v "$QUEUE")"
  [[ "$existing" == *"$URI"* ]] || { print -u2 "refusing to reuse non-loopback queue"; exit 1; }
  lpadmin -x "$QUEUE"
fi
lpadmin -p "$QUEUE" -E -v "$URI" -P "$CUSTOM_PPD"
lpstat -v "$QUEUE" > "$EVIDENCE/queue-created.txt"
grep -F -- "$URI" "$EVIDENCE/queue-created.txt" >/dev/null
lp_args=(lp -d "$QUEUE" -t "ET-8550 PWG baseline capture")
for setting in "$@"; do
  lp_args+=(-o "$setting")
done
lp_args+=("$INPUT")
"${lp_args[@]}" > "$EVIDENCE/submission.txt"
sleep 15
lpstat -W all -o "$QUEUE" > "$EVIDENCE/jobs.txt" || true
find "$TRANSPORT" -maxdepth 1 -type f -name '*.prn' -print > "$EVIDENCE/captures.txt"
[[ -s "$EVIDENCE/captures.txt" ]] || { print -u2 "no PWG capture completed"; exit 1; }
print -r -- "loopback PWG capture completed" > "$EVIDENCE/result.txt"
