#!/bin/zsh
# Validate or submit a complete, already-observed ESC/P-R2 stream over direct IPP.
# Validation is non-printing. Submission requires --confirm-submit and is logged locally.
set -euo pipefail

PRINTER_URI=${EPS_PRINTER_URI:-'ipps://EPSON5ADBED.local.:631/ipp/print'}
MIME_TYPE='application/vnd.epson.escpr'
TEST_DIR=/usr/share/cups/ipptool
REPO_ROOT=${0:A:h:h:h:h:h:h:h}

usage() {
  print -u2 "usage: $0 <stream.escpr> <evidence-directory> [--confirm-submit]"
  exit 64
}
(( $# == 2 || $# == 3 )) || usage
STREAM=${1:A}
EVIDENCE=${2:A}
CONFIRM=${3:-}
[[ -f "$STREAM" ]] || { print -u2 "stream not found: $STREAM"; exit 66; }
[[ "$EVIDENCE" == "$REPO_ROOT"/* ]] || { print -u2 "evidence directory must be inside the repository"; exit 64; }
[[ -f "$TEST_DIR/validate-job.test" && -f "$TEST_DIR/print-job-letter.test" ]] || { print -u2 'CUPS ipptool tests unavailable'; exit 69; }
case "$CONFIRM" in
  '') ;;
  --confirm-submit) ;;
  *) usage ;;
esac

mkdir -p "$EVIDENCE"
{
  print -r -- "printer_uri=$PRINTER_URI"
  print -r -- "mime_type=$MIME_TYPE"
  shasum -a 256 "$STREAM"
} > "$EVIDENCE/submission.txt"

# This request has no FILE directive and therefore does not print.
ipptool -tv -d "filetype=$MIME_TYPE" "$PRINTER_URI" "$TEST_DIR/validate-job.test" \
  > "$EVIDENCE/validate-job.txt" 2>&1

if [[ "$CONFIRM" != --confirm-submit ]]; then
  print -r -- 'validated only; rerun with --confirm-submit to print' > "$EVIDENCE/result.txt"
  print -r -- 'native stream accepted for validation; no print submitted'
  exit 0
fi

ipptool -tv -f "$STREAM" -d "filetype=$MIME_TYPE" "$PRINTER_URI" "$TEST_DIR/print-job-letter.test" \
  > "$EVIDENCE/print-job.txt" 2>&1
print -r -- 'native stream submitted directly over IPP' > "$EVIDENCE/result.txt"
print -r -- 'native ESC/P-R2 stream submitted'
