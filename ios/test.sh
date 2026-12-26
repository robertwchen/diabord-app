#!/bin/zsh
# Checks the iPhone app on a Mac: its rules, that it can read the Mac's data, and that every screen compiles for an iPhone.
set -e
cd "${0:A:h}/.."
out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
(swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macos15.0" ios/Diabord/Store.swift ios/test/checks.swift -o "$out/checks"
 DIABORD_DATA="$out/data" node --disable-warning=ExperimentalWarning ios/test/sample.js && "$out/checks" server/library.json "$out/data/Diabord for iPhone.diabord") & rules=$!
xcrun -sdk iphoneos swiftc -swift-version 5 -parse-as-library -typecheck -D DEBUG -target arm64-apple-ios18.0 ios/Diabord/*.swift finder/score.swift & screens=$!
wait $rules; wait $screens
echo "Every screen compiles for an iPhone"
