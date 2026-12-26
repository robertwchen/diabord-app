#!/bin/zsh
# Sets Diabord up on this Mac from its source: checks what that needs, builds it and puts Diabord in Applications.
# Safe to run again. It downloads nothing, needs no password and changes no settings.
set -e
cd "${0:A:h}"
missing=()
[[ "$(uname)" == Darwin ]] || { echo "Diabord needs a Mac. To look around on another computer: npm run demo"; exit 1; }
[[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ]] || missing+=("macOS 14 or newer. Update in System Settings, General, Software Update.")
xcrun --find swiftc >/dev/null 2>&1 || missing+=("Apple’s command line tools. Get them with: xcode-select --install")
if ! command -v node >/dev/null; then missing+=("Node.js 24 or newer. Get it from https://nodejs.org, or with Homebrew: brew install node")
elif [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]]; then missing+=("Node.js 24 or newer. This Mac has $(node -v) at $(command -v node).")
fi
if (( ${#missing} )); then echo "Diabord still needs:"; printf '  - %s\n' "${missing[@]}"; exit 1; fi
[[ "$1" == --check ]] && { echo "Everything Diabord needs is here."; exit 0; }

app/build.sh
echo
echo "Done. Open Diabord from Applications. macOS will ask whether Diabord may use your photos: choose “Allow Full Access”."
echo "Keep this folder where it is: the app runs from it. Your data is kept apart, in ~/Library/Application Support/Diabord."
