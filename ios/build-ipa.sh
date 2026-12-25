#!/usr/bin/env bash
# Builds an unsigned iOS .ipa into ios/build/Lifelog.ipa for sideloading
# (AltStore, SideStore, Sideloadly). For TestFlight or direct Xcode install,
# open ios/Lifelog.xcodeproj in Xcode instead.
set -euo pipefail

cd "$(dirname "$0")"
OUT="build"
ARCHIVE="$OUT/Lifelog.xcarchive"
IPA="$OUT/Lifelog.ipa"

rm -rf "$OUT"
mkdir -p "$OUT/Payload"

xcodebuild \
  -project Lifelog.xcodeproj \
  -scheme Lifelog \
  -configuration Release \
  -sdk iphoneos \
  -archivePath "$ARCHIVE" \
  CODE_SIGNING_ALLOWED=NO \
  archive

cp -R "$ARCHIVE/Products/Applications/Lifelog.app" "$OUT/Payload/Lifelog.app"
(cd "$OUT" && zip -qr "$(basename "$IPA")" Payload)
rm -rf "$OUT/Payload"

echo "Built $PWD/$IPA"
