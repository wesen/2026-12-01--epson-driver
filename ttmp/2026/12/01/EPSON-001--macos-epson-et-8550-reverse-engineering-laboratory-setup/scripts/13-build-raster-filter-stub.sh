#!/bin/zsh
set -euo pipefail

repo_root=${0:A:h:h:h:h:h:h:h}
source_file="$repo_root/tools/raster_filter_stub.c"
output_dir="$repo_root/artifacts/stubs"
mkdir -p "$output_dir"

clang -arch arm64 -std=c17 -Wall -Wextra -Werror -O2 \
  "$source_file" -o "$output_dir/rastertoescpII-stub"
codesign --force --sign - "$output_dir/rastertoescpII-stub"
shasum -a 256 "$output_dir/rastertoescpII-stub"
file "$output_dir/rastertoescpII-stub"
