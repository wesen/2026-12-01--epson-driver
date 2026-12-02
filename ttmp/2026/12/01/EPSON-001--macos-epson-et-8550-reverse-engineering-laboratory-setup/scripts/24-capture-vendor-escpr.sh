#!/bin/zsh
# Capture the installed Epson filter's printer-language output through loopback.
# The temporary queue is hard-wired to a local capture sink; it never contacts
# the physical printer.  Use one invocation per differential-control fixture.
set -euo pipefail

QUEUE="ET8550_ESCPR_Capture_Probe"
PORT=19102
# CUPS' AppSocket backend needs waiteof to treat the listener's EOF as a
# completed device write. Without it the locally captured job can remain in
# printing state even though the sink has no physical destination.
URI="socket://127.0.0.1:$PORT/?waiteof=true"
PPD="/etc/cups/ppd/EPSON_ET_8550_Series.ppd"
REPO_ROOT=${0:A:h:h:h:h:h:h:h}
# Keep the default below the automation execution window so the trap can clean
# up a local-only queue. Set WAIT_SECONDS for an interactive investigation.
WAIT_SECONDS=${WAIT_SECONDS:-20}
DIAGNOSTIC_SAMPLE=${DIAGNOSTIC_SAMPLE:-0}
PRIVILEGED_SAMPLE=${PRIVILEGED_SAMPLE:-0}

usage() {
  print -u2 "usage: $0 <input-image-or-document> <new-evidence-directory> [OPTION=VALUE ...]"
  exit 64
}

(( $# >= 2 )) || usage
INPUT=${1:A}
EVIDENCE=${2:A}
shift 2
[[ -f "$INPUT" && -f "$PPD" ]] || { print -u2 "missing input or Epson PPD"; exit 66; }
[[ ! -e "$EVIDENCE" ]] || { print -u2 "evidence directory must not exist: $EVIDENCE"; exit 73; }
mkdir -p "$EVIDENCE"
TRANSPORT="$EVIDENCE/transport"
LISTENER_PID=""

cleanup() {
  local configured
  if [[ -n "$LISTENER_PID" ]]; then
    kill -TERM "$LISTENER_PID" 2>/dev/null || true
    wait "$LISTENER_PID" 2>/dev/null || true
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

uv run python "$REPO_ROOT/tools/capture_only.py" --output "$TRANSPORT" --port "$PORT" \
  > "$EVIDENCE/listener.log" 2>&1 &
LISTENER_PID=$!
for _ in {1..100}; do
  [[ -f "$TRANSPORT/session.json" ]] && break
  sleep 0.1
done
[[ -f "$TRANSPORT/session.json" ]] || { print -u2 "capture listener did not start"; exit 1; }
grep -F -- '"physical_destination": null' "$TRANSPORT/session.json" > "$EVIDENCE/listener-safety.txt"

if lpstat -v "$QUEUE" >/dev/null 2>&1; then
  existing="$(lpstat -v "$QUEUE")"
  [[ "$existing" == *"$URI"* ]] || { print -u2 "refusing to reuse non-loopback queue"; exit 1; }
  lpadmin -x "$QUEUE"
fi
lpadmin -p "$QUEUE" -E -v "$URI" -P "$PPD"
lpstat -v "$QUEUE" > "$EVIDENCE/queue-created.txt"
grep -F -- "$URI" "$EVIDENCE/queue-created.txt" >/dev/null

lp_args=(lp -d "$QUEUE" -t "ET-8550 native ESC/P-R2 capture")
for setting in "$@"; do
  lp_args+=(-o "$setting")
done
lp_args+=("$INPUT")
"${lp_args[@]}" > "$EVIDENCE/submission.txt"

integer elapsed=0
while (( elapsed < WAIT_SECONDS )); do
  # An empty zsh `(N)` glob has non-zero status. Under `set -e`, normalize
  # that expected pre-capture state so the poll reaches its diagnostics.
  files=("$TRANSPORT"/*.prn(N)) || files=()
  if (( ${#files[@]} )); then
    break
  fi
  if (( DIAGNOSTIC_SAMPLE == 1 && elapsed == 5 )); then
    ps -axo pid,ppid,user,state,etime,command > "$EVIDENCE/process-snapshot.txt" || true
    # CUPS replaces the filter command line with the queue/job title, so select
    # the known temporary queue rather than the original executable basename.
    pids=($(awk '/ET8550_ESCPR_Capture_Probe/ {print $1}' "$EVIDENCE/process-snapshot.txt"))
    for pid in "${pids[@]}"; do
      if (( PRIVILEGED_SAMPLE == 1 )); then
        # -n refuses a password prompt. A host without existing passwordless
        # access records the refusal and does not elevate.
        sudo -n sample "$pid" 1 1 > "$EVIDENCE/sample-$pid.txt" 2>&1 || true
      else
        sample "$pid" 1 1 > "$EVIDENCE/sample-$pid.txt" 2>&1 || true
      fi
    done
  fi
  sleep 1
  (( elapsed += 1 ))
done
find "$TRANSPORT" -maxdepth 1 -type f -name '*.prn' -print > "$EVIDENCE/captures.txt"
lpstat -W all -o "$QUEUE" > "$EVIDENCE/jobs.txt" || true
lpstat -p "$QUEUE" -l > "$EVIDENCE/printer-status.txt" || true
[[ -s "$EVIDENCE/captures.txt" ]] || { print -u2 "no complete ESC/P-R2 capture received"; exit 1; }
CAPTURE=$(head -n 1 "$EVIDENCE/captures.txt")
cp "$CAPTURE" "$EVIDENCE/output.escpr"
shasum -a 256 "$EVIDENCE/output.escpr" > "$EVIDENCE/output.escpr.sha256"
print -r -- "captured loopback-only native stream: $CAPTURE" > "$EVIDENCE/result.txt"
