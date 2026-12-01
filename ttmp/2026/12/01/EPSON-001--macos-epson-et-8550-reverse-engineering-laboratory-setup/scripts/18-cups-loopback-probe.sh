#!/bin/zsh
# Exercise Epson's installed CUPS chain without a network path to the printer.
# The queue can only use the loopback discard endpoint socket://127.0.0.1:9.
set -euo pipefail

QUEUE="ET8550_Loopback_Probe"
URI="socket://127.0.0.1:9"
PPD="/etc/cups/ppd/EPSON_ET_8550_Series.ppd"

usage() {
  print -u2 "usage: $0 <input-image-or-document> <evidence-directory> [OPTION=VALUE ...]"
  exit 64
}

(( $# >= 2 )) || usage
INPUT="$1"
EVIDENCE_DIR="$2"
shift 2
[[ -f "$INPUT" ]] || { print -u2 "input does not exist: $INPUT"; exit 66; }
[[ -f "$PPD" ]] || { print -u2 "Epson source PPD does not exist: $PPD"; exit 66; }

mkdir -p "$EVIDENCE_DIR"

cleanup() {
  local configured
  configured="$(lpstat -v "$QUEUE" 2>&1 || true)"
  print -r -- "$configured" > "$EVIDENCE_DIR/queue-before-cleanup.txt"
  if [[ "$configured" == *"$URI"* ]]; then
    lpadmin -x "$QUEUE"
    print -r -- "removed $QUEUE after confirming $URI" > "$EVIDENCE_DIR/cleanup.txt"
  else
    print -u2 "refusing to remove $QUEUE: its loopback URI was not confirmed"
    print -r -- "refused removal: loopback URI was not confirmed" > "$EVIDENCE_DIR/cleanup.txt"
  fi
}
trap cleanup EXIT

if lpstat -v "$QUEUE" >/dev/null 2>&1; then
  existing="$(lpstat -v "$QUEUE")"
  if [[ "$existing" != *"$URI"* ]]; then
    print -u2 "refusing to reuse $QUEUE: it is not already this probe's loopback queue"
    exit 1
  fi
  lpadmin -x "$QUEUE"
fi
lpadmin -p "$QUEUE" -E -v "$URI" -P "$PPD"
lpstat -v "$QUEUE" > "$EVIDENCE_DIR/queue-created.txt"
grep -F -- "$URI" "$EVIDENCE_DIR/queue-created.txt" >/dev/null || {
  print -u2 "queue URI invariant failed"
  exit 1
}

lp_args=(lp -d "$QUEUE" -t "ET-8550 loopback probe")
for setting in "$@"; do
  lp_args+=(-o "$setting")
done
lp_args+=("$INPUT")
"${lp_args[@]}" > "$EVIDENCE_DIR/submission.txt"
sleep 8
lpstat -W all -o "$QUEUE" > "$EVIDENCE_DIR/jobs.txt" || true
lpstat -p "$QUEUE" -l > "$EVIDENCE_DIR/printer-status.txt" || true
print -r -- "loopback URI confirmed: $URI" > "$EVIDENCE_DIR/result.txt"
