#!/bin/bash
# electron-builder drops every node_modules folder from extraResources, so the packaged
# Next server had no "next" module. Copy it in before makensis builds the installer.
set -e
cd "$(dirname "$0")/../device/electron"
cp -a ../../.next/standalone/node_modules dist/win-unpacked/resources/next-standalone/node_modules
test -f dist/win-unpacked/resources/next-standalone/node_modules/next/package.json
echo "node_modules copied: $(du -sh dist/win-unpacked/resources/next-standalone/node_modules | cut -f1)"
