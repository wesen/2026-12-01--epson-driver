#!/bin/zsh
# Compile and run the narrow PIC lifecycle/resolution probe outside the
# repository. It never submits a job, sets PIC data, or invokes a filter;
# explicit resolution modes only call Epson's local PIC APIs.
set -euo pipefail

REPO_ROOT=${0:A:h:h:h:h:h:h:h}
SOURCE="$REPO_ROOT/tools/picctl.c"
WORKDIR=$(mktemp -d "${TMPDIR:-/tmp}/epson-picctl.XXXXXX")
trap 'rm -rf "$WORKDIR"' EXIT

xcrun clang -arch arm64 -std=c17 -Wall -Wextra -Werror -O2 "$SOURCE" -o "$WORKDIR/picctl"
"$WORKDIR/picctl" "$@"
