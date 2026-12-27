#!/bin/zsh
# Runs the iPhone app in a window on this Mac with made-up videos, for when there is no Simulator. It never asks for Photos.
# ios/try-on-mac.sh [screen]   Screens: videos, tricks, learned, settings, trick, tutorial, name, several. "first" shows a new phone.
# ios/try-on-mac.sh walk       Presses its way through the app by itself and says what went wrong.
set -e
cd "${0:A:h}"
app="$PWD/build/Diabord phone.app"; sdk="$(xcrun --sdk macosx --show-sdk-path)"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
clang -dynamiclib -target "$(uname -m)-apple-ios18.0-macabi" -isysroot "$sdk" -Wl,-U,__AXSAccessibilityEnabled,-U,__AXSApplicationAccessibilityEnabled -install_name @executable_path/heard.dylib test/heard.c -o "$app/Contents/MacOS/heard.dylib"
swiftc -swift-version 6 -warnings-as-errors -parse-as-library -D DEBUG -D WALK -module-name Diabord -target "$(uname -m)-apple-ios18.0-macabi" -sdk "$sdk" -F "$sdk/System/iOSSupport/System/Library/Frameworks" \
  -I "$sdk/System/iOSSupport/usr/lib/swift" -L "$sdk/System/iOSSupport/usr/lib/swift" Diabord/*.swift test/walk.swift ../finder/score.swift "$app/Contents/MacOS/heard.dylib" -o "$app/Contents/MacOS/Diabord"
cp ../finder/model.json ../server/library.json icon/icon@3x.png "$app/Contents/Resources/"
cp Info.plist "$app/Contents/Info.plist"
for kv in "CFBundleIdentifier local.diabord.phone.try" "CFBundleName Diabord phone" "CFBundleExecutable Diabord" "CFBundlePackageType APPL" "CFBundleShortVersionString 0.1.0" "CFBundleVersion 1" "LSMinimumSystemVersion 15.0"; do
  plutil -insert "${kv%% *}" -string "${kv#* }" "$app/Contents/Info.plist"
done
plutil -replace CFBundleDocumentTypes.0.LSHandlerRank -string None "$app/Contents/Info.plist" # So the Mac doesn't open real copies with it.
plutil -insert CFBundleSupportedPlatforms -json '["MacOSX"]' "$app/Contents/Info.plist"
plutil -insert UIDeviceFamily -json '[1,2]' "$app/Contents/Info.plist"
codesign --force --sign - "$app" 2>/dev/null
[[ "$1" == --build ]] && exit 0
if [[ "$1" == walk ]]; then
  out="$PWD/build/walk"; data="$(mktemp -d)"; parts=(app videos dark first copy); mkdir -p "$out"
  DIABORD_DATA="$data" node --disable-warning=ExperimentalWarning test/sample.js > /dev/null
  for part in $parts; do
    more=(); file=(); [[ $part == first ]] && more=(-first); [[ $part == copy ]] && file=("$data/Diabord for iPhone.diabord")
    : > "$out/$part.txt"; open -n -g -W --stderr "$out/$part.txt" -a "$app" $file --args -demo $more -walk $part "$out" & sleep 1
  done; wait
  right=0; for part in $parts; do grep -E "^  |ok, |rror:" "$out/$part.txt" || true; tail -1 "$out/$part.txt" | grep -q " 0 bad" && right=$((right + 1)); done
  [[ $right == $#parts ]] || { echo "Something is wrong. Pictures and messages: $out"; exit 1 }
  exit 0
fi
args=(-demo); [[ "$1" == first ]] && args+=(-first); [[ -n "$1" && "$1" != first ]] && args+=(-screen "$1")
open -n -g "$app" --args "${args[@]}"
