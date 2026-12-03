#!/bin/sh
# Make the Mac app and its DMG.   scripts/make-dmg.sh [arm64|x64]
# With a certificate from Apple, the app is signed with it and checked by Apple. Set all of these:
#   CSC_LINK (the .p12 file, or its base64 text), CSC_KEY_PASSWORD,
#   APPLE_API_KEY (the .p8 file), APPLE_API_KEY_ID, APPLE_API_ISSUER
# Without CSC_LINK, the app is signed without a name, and macOS warns about it.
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
if [ -n "${CSC_LINK:-}" ]; then
  : "${CSC_KEY_PASSWORD:?}" "${APPLE_API_KEY:?}" "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER:?}"
  sign='-c.forceCodeSigning=true'; readme=READ-ME-FIRST-SIGNED.txt
else
  sign='-c.mac.identity=- -c.mac.hardenedRuntime=false'; readme=READ-ME-FIRST.txt
fi
npx electron-builder --mac dir "--$arch" ${dist:+"$dist"} $sign -c.directories.output="$release" --publish never
app=$release/mac/Proofsheet.app
[ "$arch" = arm64 ] && app=$release/mac-arm64/Proofsheet.app
codesign --verify --deep --strict "$app"
if [ -n "${CSC_LINK:-}" ]; then xcrun stapler validate "$app"; spctl -a -t exec -vv "$app"; fi      # would macOS open it?
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp -R "$app" "$work/"; ln -s /Applications "$work/Applications"; cp "build/$readme" "$work/Read me first.txt"
out="$release/Proofsheet-$version-mac-$arch.dmg"
rm -f "$out"
# macOS is sometimes still busy with the new files. Then try again.
for try in 1 2 3 4; do
  hdiutil create -quiet -volname "Proofsheet $version" -srcfolder "$work" -format UDZO "$out" && break
  [ $try = 4 ] && exit 1
  rm -f "$out"; sleep 5
done
ls -lh "$out"
