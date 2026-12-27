#!/bin/zsh
# Checks the iPhone app on a Mac: its style, its rules, that it can read the Mac's data, and that every screen compiles for an iPhone.
# Style: xcrun swift-format format -i -r ios/Diabord ios/test puts it right.
set -e
cd "${0:A:h}/.."
xcrun swift-format lint --strict -r ios/Diabord ios/test
out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
(swiftc -swift-version 6 -warnings-as-errors -parse-as-library -target "$(uname -m)-apple-macos15.0" ios/Diabord/{Models,Rules,Mac,Disk,Store}.swift ios/test/{checks,cases}.swift -o "$out/checks"
 DIABORD_DATA="$out/data" node --disable-warning=ExperimentalWarning ios/test/sample.js && "$out/checks" server/library.json test/rules.json "$out/data/Diabord for iPhone.diabord") & rules=$!
xcrun -sdk iphoneos swiftc -swift-version 6 -warnings-as-errors -parse-as-library -wmo -emit-sil -o "$out/phone.sil" -D DEBUG -target arm64-apple-ios18.0 ios/Diabord/*.swift finder/score.swift & screens=$!
wait $rules; wait $screens
echo "Every screen compiles for an iPhone"
