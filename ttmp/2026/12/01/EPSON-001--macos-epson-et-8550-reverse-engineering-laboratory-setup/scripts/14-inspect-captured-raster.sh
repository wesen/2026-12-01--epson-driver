#!/bin/zsh
set -euo pipefail

repo_root=${0:A:h:h:h:h:h:h:h}
sdk=$(xcrun --show-sdk-path)
source_file="$repo_root/tools/inspect_cups_raster.c"
binary="$repo_root/artifacts/stubs/inspect-cups-raster"
input=${1:-$repo_root/artifacts/captures/print-layout-raster-stub-2921/job-2921-*/input.raster}

mkdir -p "${binary:h}"
clang -std=c17 -Wall -Wextra -Werror -O2 \
  -isysroot "$sdk" "$source_file" -lcups -o "$binary"
"$binary" $~input
