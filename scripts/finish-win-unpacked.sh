#!/bin/bash
# Runs after electron-builder, before makensis.
# 1. electron-builder drops every node_modules folder from extraResources, so the
#    packaged Next server had no "next" module. Copy it in.
# 2. Stamp the build so the app can refuse a half-copied install folder.
set -e
cd "$(dirname "$0")/../device/electron"
cp -a ../../.next/standalone/node_modules dist/win-unpacked/resources/next-standalone/node_modules
test -f dist/win-unpacked/resources/next-standalone/node_modules/next/package.json
VERSION=$(node -p "require('./package.json').version")
echo "$VERSION" > dist/win-unpacked/resources/version.txt
echo "node_modules: $(du -sh dist/win-unpacked/resources/next-standalone/node_modules | cut -f1), version.txt: $VERSION"
