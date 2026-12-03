#!/bin/sh
# Make the Linux app as a .tar.gz: unpack it, start "proofsheet".   scripts/make-linux.sh [x64|arm64]
# ELECTRON_ZIPS: a folder with electron-v<version>-linux-<arch>.zip. Without it, electron-builder downloads that file.
set -eu
cd "$(dirname "$0")/.."
arch=${1:-x64}
version=$(node -p "require('./package.json').version")
scripts/build-backend.sh "linux-$arch"
npx electron-vite build
npx electron-builder --linux dir "--$arch" ${ELECTRON_ZIPS:+-c.electronDist="$ELECTRON_ZIPS"} --publish never
app=release/linux-unpacked
[ "$arch" = arm64 ] && app=release/linux-arm64-unpacked
name="Proofsheet-$version-linux-$arch"
rm -rf "release/$name" "release/$name.tar.gz"
mv "$app" "release/$name"
owner='--uid 0 --gid 0 --uname root --gname root'                                   # tar on a Mac
tar --version | grep -q GNU && owner='--owner=root:0 --group=root:0'                # tar on Linux
COPYFILE_DISABLE=1 tar --no-xattrs $owner -C release -czf "release/$name.tar.gz" "$name"
ls -lh "release/$name.tar.gz"
