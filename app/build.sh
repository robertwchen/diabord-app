#!/bin/zsh
# app/build.sh              Builds Diabord into Applications for this Mac. It runs the code in this folder with your Node.js.
# app/build.sh --download   Makes app/build/Diabord.dmg for everyone else: all of it inside, for any Mac with macOS 14 or newer.
set -e
cd "${0:A:h}"
if [[ "$1" == --download ]]; then download=1; archs=(arm64 x86_64); bundle="$PWD/build/download/Diabord.app"
else archs=("$(uname -m)"); bundle="$PWD/build/Diabord.app"; fi
app="$bundle/Contents"
rm -rf "$bundle"; mkdir -p build/node "$app/MacOS" "$app/Helpers" "$app/Resources"

# compile <program> <files>: one program for every kind of Mac it has to run on.
compile() {
  local out="$1" part="build/${1:t}" jobs=(); shift
  for a in $archs; do swiftc -O -target "$a-apple-macos14.0" "$@" -o "$part-$a" & jobs+=($!); done
  for j in $jobs; do wait $j; done
  lipo -create "$part-"${^archs} -output "$out"
}
if [[ ! -f build/icon.icns || icon.swift -nt build/icon.icns ]]; then
  swiftc icon.swift -o build/icon && build/icon build/icon.iconset && iconutil -c icns build/icon.iconset -o build/icon.icns
fi
compile "$app/MacOS/Diabord" main.swift photos.swift
compile "$app/Helpers/finder" ../finder/main.swift ../finder/score.swift
cp build/icon.icns "$app/Resources/"
cp Info.plist "$app/"
plutil -replace CFBundleShortVersionString -string "$(plutil -extract version raw ../package.json)" "$app/Info.plist"

if [[ $download ]]; then
  # The official Node.js for both kinds of Mac, checked against the checksums nodejs.org publishes.
  v=node-v24.24.0-darwin
  for a sum in arm64 b44dda7ea8b483f634fc68905757ce3f75f20a52467d748a12dfc364eb605960 x64 9f749d88dc6e897408052afabe47634f9543b3f79a1e019324cbc8adba4c4862; do
    [[ -f "build/node/$v-$a.tar.xz" ]] || curl -fL --progress-bar "https://nodejs.org/dist/v24.24.0/$v-$a.tar.xz" -o "build/node/$v-$a.tar.xz"
    echo "$sum  build/node/$v-$a.tar.xz" | shasum -a 256 -c - >/dev/null
    tar -xJf "build/node/$v-$a.tar.xz" -C build/node "$v-$a/bin/node" "$v-$a/LICENSE"
  done
  lipo -create "build/node/$v-"{arm64,x64}/bin/node -output "$app/Helpers/node"
  cp "build/node/$v-arm64/LICENSE" "$app/Resources/Node.js license.txt"
  cp ../LICENSE ../package.json "$app/Resources/"
  cp -R ../server ../public "$app/Resources/"
  mkdir "$app/Resources/finder"; cp ../finder/model.json "$app/Resources/finder/"
else
  plutil -insert DiabordHome -string "${PWD:h}" "$app/Info.plist"
  plutil -insert DiabordNode -string "$(command -v node)" "$app/Info.plist"
fi
codesign --force --sign - "$app/Helpers/finder" "$bundle"

if [[ $download ]]; then
  ln -sfn /Applications build/download/Applications
  hdiutil create -quiet -ov -volname Diabord -srcfolder build/download -format ULMO build/Diabord.dmg
  echo "Built $PWD/build/Diabord.dmg ($(du -h build/Diabord.dmg | cut -f1 | tr -d ' '))"
  exit
fi
# Swapped in only now, so an open Diabord keeps running until you quit it.
final="${DIABORD_APP:-/Applications/Diabord.app}"; old="$(mktemp -d)"
[[ -e "$final" ]] && mv "$final" "$old/"
mv "$bundle" "$final"
rm -rf "$old"
echo "Built $final. If Diabord is open, quit it and open it again to see the change."
