#!/bin/zsh
# Compile and run the narrow PICCommon lifecycle probe outside the repository.
# It only creates and disposes an opaque PIC instance; no printer or CUPS APIs
# are linked or callable from the source.
set -euo pipefail

REPO_ROOT=${0:A:h:h:h:h:h:h:h}
SOURCE="$REPO_ROOT/tools/picctl.c"
WORKDIR=$(mktemp -d "${TMPDIR:-/tmp}/epson-picctl.XXXXXX")
trap 'rm -rf "$WORKDIR"' EXIT

xcrun clang -arch arm64 -std=c17 -Wall -Wextra -Werror -O2 "$SOURCE" -o "$WORKDIR/picctl"
"$WORKDIR/picctl" "$@"
