#!/usr/bin/env bash
# Build Epson's pinned Linux ESC/P-R2 filter and capture output to a file.
# The Docker container always uses --network none; no physical printer is reachable.
set -euo pipefail

DOCKER=${EPS_DOCKER:-docker}
if ! command -v "$DOCKER" >/dev/null 2>&1; then
  if [[ "$DOCKER" == docker && -x /Applications/Docker.app/Contents/Resources/bin/docker ]]; then
    DOCKER=/Applications/Docker.app/Contents/Resources/bin/docker
  else
    printf '%s\n' "Docker executable not found: $DOCKER" >&2
    exit 69
  fi
fi
IMAGE=${EPS_DOCKER_IMAGE:-epson-escpr2-capture:local}
SCRIPT_DIR=$(CDPATH= cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
REPO_ROOT=$(CDPATH= cd "$SCRIPT_DIR/../../../../../.." && pwd -P)
SOURCE="$REPO_ROOT/upstream/epson-inkjet-printer-escpr2"
EXTRACTOR="$REPO_ROOT/containers/escpr2-capture/extract_linux_filter_input.c"

usage() {
  printf '%s\n' "usage: $0 [--filter-input] <input> <evidence-directory> [brightness contrast saturation]" >&2
  exit 64
}
RAW_INPUT=0
if [[ ${1:-} == --filter-input ]]; then
  RAW_INPUT=1
  shift
fi
(( $# == 2 || $# == 5 )) || usage
INPUT=$(python3 -c 'import pathlib, sys; print(pathlib.Path(sys.argv[1]).resolve())' "$1")
EVIDENCE=$(python3 -c 'import pathlib, sys; print(pathlib.Path(sys.argv[1]).resolve())' "$2")
BRIGHTNESS=${3:-0}
CONTRAST=${4:-0}
SATURATION=${5:-0}
MEDIA_TYPE=${EPS_MEDIA_TYPE:-PMMATT_HIGH}
INPUT_SLOT=${EPS_INPUT_SLOT:-RearPaperFeed}
PAGE_SIZE=${EPS_PAGE_SIZE:-Letter}
INK=${EPS_INK:-COLOR}
# The ET-8550 PPD sets 360 dpi for every MediaType; 720 is a research override.
RESOLUTION=${EPS_RESOLUTION:-360}
[[ "$RESOLUTION" == 360 || "$RESOLUTION" == 720 ]] || { printf '%s\n' "resolution must be 360 or 720" >&2; exit 64; }
# Research override: the ET-8550 PPD advertises 3 (RLE and RHV2), 16 lines.
COMPRESSION=${EPS_COMPRESSION:-3}
[[ "$COMPRESSION" == 1 || "$COMPRESSION" == 3 ]] || { printf '%s\n' "compression must be 1 (RLE) or 3 (PPD default)" >&2; exit 64; }
case "$INK" in
  COLOR) BYTES_PER_PIXEL=3; FILTER_INPUT_NAME=filter-input.rgb ;;
  MONO) BYTES_PER_PIXEL=1; FILTER_INPUT_NAME=filter-input.gray ;;
  *) printf '%s\n' "unsupported ink mode: $INK" >&2; exit 64 ;;
esac
[[ "$RAW_INPUT" == 1 || "$INK" == COLOR ]] || { printf '%s\n' "CUPS raster extractor supports RGB only" >&2; exit 64; }
case "$PAGE_SIZE" in
  Letter) WIDTH=5952; HEIGHT=7752 ;;
  A4) WIDTH=5784; HEIGHT=8250 ;;
  2L) WIDTH=3432; HEIGHT=4876 ;;
  8x10) WIDTH=5592; HEIGHT=7032 ;;
  4X6FULL) WIDTH=2712; HEIGHT=4152 ;;
  T4X6FULL) WIDTH=2880; HEIGHT=4320 ;;
  *) printf '%s\n' "unsupported page size: $PAGE_SIZE" >&2; exit 64 ;;
esac
# The table above is in 720-dpi pixels; every entry is even.
WIDTH=$((WIDTH * RESOLUTION / 720)); HEIGHT=$((HEIGHT * RESOLUTION / 720))
[[ -f "$INPUT" && -f "$EXTRACTOR" && -d "$SOURCE" ]] || { printf '%s\n' "missing input, source, or extractor" >&2; exit 66; }
[[ "$INPUT" == "$REPO_ROOT"/* && "$EVIDENCE" == "$REPO_ROOT"/* ]] || { printf '%s\n' "input and evidence must be inside the repository" >&2; exit 64; }
for value in "$BRIGHTNESS" "$CONTRAST" "$SATURATION"; do
  [[ "$value" =~ ^-?(0|[1-9][0-9]?)$ ]] || { printf '%s\n' "adjustments must be integers between -50 and 50" >&2; exit 64; }
  (( value >= -50 && value <= 50 )) || { printf '%s\n' "Linux ESC/P-R2 adjustments must be between -50 and 50" >&2; exit 64; }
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
  --env PAGE_SIZE="$PAGE_SIZE" \
  --env INK="$INK" \
  --env COMPRESSION="$COMPRESSION" \
  --env BYTES_PER_PIXEL="$BYTES_PER_PIXEL" \
  --env FILTER_INPUT_NAME="$FILTER_INPUT_NAME" \
  --env RESOLUTION="$RESOLUTION" \
  --env WIDTH="$WIDTH" \
  --env HEIGHT="$HEIGHT" \
  "$IMAGE" bash -lc '
    set -euo pipefail
    cp -a /work/upstream/epson-inkjet-printer-escpr2 /tmp/escpr2
    build_dir=$(mktemp -d)
    cd "$build_dir"
    /tmp/escpr2/configure --disable-shared >/tmp/configure.log
    cp /tmp/escpr2/escprlib/lib/libescpr2_*.a /tmp/escpr2/escprlib/lib/libescpr2.la escprlib/lib/
    make -C escprlib/lib all >/tmp/make-lib-archive.log
    make -C escprlib libescpr2.la >/tmp/make-lib.log
    make -C src epson-escpr2 >/tmp/make-filter.log
    gcc -Wall -Wextra -O2 -o /tmp/extract-linux-filter-input \
      /work/containers/escpr2-capture/extract_linux_filter_input.c -lcupsimage -lcups
    if [[ "$RAW_INPUT" == 1 ]]; then
      expected=$((2 + WIDTH * HEIGHT * BYTES_PER_PIXEL))
      [[ $(wc -c < "$INPUT") -eq "$expected" ]] || { echo "raw input size does not match page geometry" >&2; exit 65; }
      cp "$INPUT" "$EVIDENCE/$FILTER_INPUT_NAME"
    else
      /tmp/extract-linux-filter-input "$INPUT" > "$EVIDENCE/$FILTER_INPUT_NAME"
    fi
    src/epson-escpr2 "EPSON ET-8550 Series" "$WIDTH" "$HEIGHT" "$RESOLUTION" "$INK" "$PAGE_SIZE" "$MEDIA_TYPE" None "$INPUT_SLOT" \
      "$BRIGHTNESS" "$CONTRAST" "$SATURATION" Off \
      "$COMPRESSION" 16 0 \
      < "$EVIDENCE/$FILTER_INPUT_NAME" > "$EVIDENCE/output.escpr"
    sha256sum "$EVIDENCE/$FILTER_INPUT_NAME" "$EVIDENCE/output.escpr" > "$EVIDENCE/hashes.txt"
    file src/epson-escpr2 "$EVIDENCE/output.escpr" > "$EVIDENCE/metadata.txt"
  '
printf '%s\n' "offline ESC/P-R2 capture complete; Docker network was disabled" > "$EVIDENCE/result.txt"
