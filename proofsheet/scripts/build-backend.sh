#!/bin/sh
# Build the Go program for one kind of computer, or for all of them.
#   scripts/build-backend.sh mac-arm64 | mac-x64 | linux-x64 | linux-arm64 | all
set -eu
cd "$(dirname "$0")/../backend"
one() {
  os=${1%-*}; arch=${1#*-}
  [ "$os" = mac ] && os=darwin
  [ "$arch" = x64 ] && arch=amd64
  mkdir -p "bin/$1"
  CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -ldflags='-s -w' -o "bin/$1/proofsheet-backend" .
  echo "backend/bin/$1/proofsheet-backend"
}
if [ "${1:-all}" = all ]; then for t in mac-arm64 mac-x64 linux-x64 linux-arm64; do one $t; done; else one "$1"; fi
