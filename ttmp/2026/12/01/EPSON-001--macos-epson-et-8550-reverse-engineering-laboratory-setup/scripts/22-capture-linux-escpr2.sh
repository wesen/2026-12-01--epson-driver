#!/bin/zsh
# Build Epson's pinned Linux ARM64 ESC/P-R2 filter and capture output to a file.
# The Docker container always uses --network none; no physical printer is reachable.
set -euo pipefail

DOCKER=/Applications/Docker.app/Contents/Resources/bin/docker
IMAGE=epson-escpr2-capture:local
REPO_ROOT=${0:A:h:h:h:h:h:h:h}
SOURCE="$REPO_ROOT/upstream/epson-inkjet-printer-escpr2"
EXTRACTOR="$REPO_ROOT/containers/escpr2-capture/extract_linux_filter_input.c"

usage() {
  print -u2 "usage: $0 [--filter-input] <input> <evidence-directory> [brightness contrast saturation]"
  exit 64
}
RAW_INPUT=0
if [[ ${1:-} == --filter-input ]]; then
  RAW_INPUT=1
  shift
fi
(( $# == 2 || $# == 5 )) || usage
INPUT=${1:A}
EVIDENCE=${2:A}
BRIGHTNESS=${3:-0}
CONTRAST=${4:-0}
SATURATION=${5:-0}
MEDIA_TYPE=${EPS_MEDIA_TYPE:-PMMATT_HIGH}
INPUT_SLOT=${EPS_INPUT_SLOT:-RearPaperFeed}
[[ -f "$INPUT" && -f "$EXTRACTOR" && -d "$SOURCE" ]] || { print -u2 "missing input, source, or extractor"; exit 66; }
[[ "$INPUT" == "$REPO_ROOT"/* && "$EVIDENCE" == "$REPO_ROOT"/* ]] || { print -u2 "input and evidence must be inside the repository"; exit 64; }
for value in "$BRIGHTNESS" "$CONTRAST" "$SATURATION"; do
  [[ "$value" == <-> || "$value" == -<-> ]] || { print -u2 "adjustments must be integers"; exit 64; }
  (( value >= -50 && value <= 50 )) || { print -u2 "Linux ESC/P-R2 adjustments must be between -50 and 50"; exit 64; }
done

INPUT_REL=${INPUT#$REPO_ROOT/}
EVIDENCE_REL=${EVIDENCE#$REPO_ROOT/}
mkdir -p "$EVIDENCE"
"$DOCKER" image inspect "$IMAGE" >/dev/null

"$DOCKER" run --rm --network none \
  --volume "$REPO_ROOT:/work" \
  --env INPUT="/work/$INPUT_REL" \
  --env EVIDENCE="/work/$EVIDENCE_REL" \
  --env RAW_INPUT="$RAW_INPUT" \
  --env BRIGHTNESS="$BRIGHTNESS" \
  --env CONTRAST="$CONTRAST" \
  --env SATURATION="$SATURATION" \
  --env MEDIA_TYPE="$MEDIA_TYPE" \
  --env INPUT_SLOT="$INPUT_SLOT" \
  "$IMAGE" bash -lc '
    set -euo pipefail
    cp -a /work/upstream/epson-inkjet-printer-escpr2 /tmp/escpr2
    build_dir=$(mktemp -d)
    cd "$build_dir"
    /tmp/escpr2/configure --disable-shared >/tmp/configure.log
    cp /tmp/escpr2/escprlib/lib/libescpr2_aarch64.a /tmp/escpr2/escprlib/lib/libescpr2.la escprlib/lib/
    make -C escprlib/lib all >/tmp/make-lib-archive.log
    make -C escprlib libescpr2.la >/tmp/make-lib.log
    make -C src epson-escpr2 >/tmp/make-filter.log
    gcc -Wall -Wextra -O2 -o /tmp/extract-linux-filter-input \
      /work/containers/escpr2-capture/extract_linux_filter_input.c -lcupsimage -lcups
    if [[ "$RAW_INPUT" == 1 ]]; then
      cp "$INPUT" "$EVIDENCE/filter-input.rgb"
    else
      /tmp/extract-linux-filter-input "$INPUT" > "$EVIDENCE/filter-input.rgb"
    fi
    src/epson-escpr2 "EPSON ET-8550 Series" 5952 7752 720 COLOR Letter "$MEDIA_TYPE" None "$INPUT_SLOT" \
      "$BRIGHTNESS" "$CONTRAST" "$SATURATION" Off \
      3 16 0 \
      < "$EVIDENCE/filter-input.rgb" > "$EVIDENCE/output.escpr"
    sha256sum "$EVIDENCE/filter-input.rgb" "$EVIDENCE/output.escpr" > "$EVIDENCE/hashes.txt"
    file src/epson-escpr2 "$EVIDENCE/output.escpr" > "$EVIDENCE/metadata.txt"
  '
print -r -- "offline ESC/P-R2 capture complete; Docker network was disabled" > "$EVIDENCE/result.txt"
