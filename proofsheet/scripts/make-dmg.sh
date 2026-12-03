#!/bin/sh
# Make the Mac app and its DMG.   scripts/make-dmg.sh [arm64|x64]
# RELEASE: another folder for the result, for example while the app in release/ is open.
set -eu
cd "$(dirname "$0")/.."
arch=${1:-$(uname -m | sed 's/x86_64/x64/')}
release=${RELEASE:-release}
version=$(node -p "require('./package.json').version")
scripts/build-backend.sh "mac-$arch"
npx electron-vite build
# The Electron that npm installed is used if it is for this kind of Mac. Otherwise electron-builder downloads it.
dist=''
[ "$arch" = "$(uname -m | sed 's/x86_64/x64/')" ] && [ -d node_modules/electron/dist ] && dist='-c.electronDist=node_modules/electron/dist'
[ -n "${ELECTRON_ZIPS:-}" ] && dist="-c.electronDist=$ELECTRON_ZIPS"      # a folder with electron-v<version>-darwin-<arch>.zip
npx electron-builder --mac dir "--$arch" ${dist:+"$dist"} -c.directories.output="$release" --publish never
app=$release/mac/Proofsheet.app
[ "$arch" = arm64 ] && app=$release/mac-arm64/Proofsheet.app
codesign --verify --deep --strict "$app"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp -R "$app" "$work/"; ln -s /Applications "$work/Applications"; cp build/READ-ME-FIRST.txt "$work/Read me first.txt"
out="$release/Proofsheet-$version-mac-$arch.dmg"
rm -f "$out"
# macOS is sometimes still busy with the new files. Then try again.
for try in 1 2 3 4; do
  hdiutil create -quiet -volname "Proofsheet $version" -srcfolder "$work" -format UDZO "$out" && break
  [ $try = 4 ] && exit 1
  rm -f "$out"; sleep 5
done
ls -lh "$out"
