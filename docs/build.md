# Build Diabord yourself

This page is about the Mac. For Windows, see [On Windows](#on-windows).

You need macOS 14 or newer, [Node.js](https://nodejs.org) 24 or newer, and Apple’s command line tools (`xcode-select --install`). There are no packages to install.

```bash
git clone https://github.com/robertwchen/diabord-app.git
cd diabord-app
./setup.sh
```

Then open **Diabord** from Applications, click **Look in Photos** and choose **Allow Full Access**.

Keep the folder where it is, because an app built this way runs from it. If you move it, run `./setup.sh` again. To update: `git pull`, `./setup.sh`, then quit and reopen Diabord.

## Let an AI set it up

Paste this into Claude Code, Codex or another assistant that can use your Mac’s terminal:

```text
Set up Diabord on this Mac for me. It is a diabolo learning app: https://github.com/robertwchen/diabord-app

1. Ask me which folder to keep it in, then clone it there. The app runs from that folder, so it has to stay.
2. Read docs/build.md and setup.sh before running anything, and tell me in two or three sentences what setup will do.
3. Run ./setup.sh --check. If something is missing, tell me what it is and ask before you install it.
4. Run ./setup.sh, then npm test. Show me the result.
5. Do not use sudo, do not change any security or privacy setting, and do not click Allow for me. Tell me when to open Diabord and what macOS will ask, and I will answer it myself.
6. Never open, change or delete anything in my Photos library.
7. Finish by telling me where the folder is, where my data is saved, and how to remove Diabord.
```

## Just look around

`npm run demo` opens Diabord with made-up videos and throws everything away afterwards. It needs only Node.js, so it should also run without a Mac. So far it has only been tried on one.

## If something goes wrong

| What you see | What to do |
|---|---|
| “Photos access is off” | Click “Open System Settings”, or go to Privacy & Security, Photos, and turn on Diabord. |
| “There are no videos in Photos on this Mac” | They are probably only on your iPhone. Turn on iCloud Photos on both. |
| “Your data comes from a newer Diabord” | Get the newest version. Nothing was changed. |
| “Node.js is missing” | Node.js moved or was updated. Run `./setup.sh` again. |
| A video takes long to start | Photos is getting it from iCloud. Diabord shows how long it has been waiting. |

## On your iPhone

An early iPhone app is in `ios/` (iOS 18 or newer). It has the same lists, finds diabolo videos in the iPhone’s own Photos, and works without a Mac. It hasn’t been tried on a real iPhone yet.

1. Install Xcode, connect the iPhone, and turn on Developer Mode on it (Settings, Privacy & Security).
2. Open `ios/Diabord.xcodeproj`, choose your Apple account as the team under Signing & Capabilities, and change the bundle identifier to one of your own. Pick your iPhone at the top and press Run. With a free Apple account the app has to be installed again after 7 days.
3. To bring your names and tricks along, run `npm run phone` on the Mac and send the file it makes to the iPhone with AirDrop. This goes one way for now: changes on the iPhone don’t reach the Mac.

## On Windows

You need [Node.js](https://nodejs.org) 24 or newer and NSIS, which makes the setup file (`winget install NSIS.NSIS`). It also works on a Mac, with `brew install makensis`.

```bash
git clone https://github.com/robertwchen/diabord-app.git
cd diabord-app
npm run windows
```

This downloads Electron, ONNX Runtime and the CLIP image model once, checks each against a fixed checksum, and makes `windows/build/Diabord-Setup.exe`. Open it to install Diabord for your own Windows account.

The recognizer on Windows is CLIP plus a small list of numbers (`windows/model.json`), because the one on the Mac is part of macOS. The file says how often it is right.

## How it is made

The server is plain Node.js with its built-in SQLite, the page is plain JavaScript, and the Mac parts are small Swift files.

| Folder | What it is |
|---|---|
| `public/` | The page: all screens, colors and themes |
| `server/` | Saves data, serves the page, looks for new videos |
| `finder/` | Says how much a picture looks like diabolo |
| `app/` | The Mac app: the window (`main.swift`), the only part with Photos access (`photos.swift`), the icon, and the script that builds it all |
| `windows/` | The Windows app: the window (`main.js`), the part that reads your folders (`videos.js`, `movie.js`), the recognizer (`eyes.html`), and what makes the setup file (`build.mjs`, `setup.nsi`) |
| `ios/` | The iPhone app. It shares the trick list and the recognizer with the Mac app |
| `test/` | Tests, made-up videos and the demo |

- `npm test`: saving, undo, settings, the finder, crashes in the middle of saving, missing and damaged data.
- `npm run test:ui`: clicks through every screen in WebKit with made-up videos.
- `npm run download`: makes `app/build/Diabord.dmg`, one app with everything inside, for Apple and Intel Macs. It downloads the official Node.js once and checks it against the published checksum.
- `npm run test:app`: opens that download the way a new Mac would, with an empty home folder and without Node.js, Apple’s tools or this folder.
- `npm run test:phone`: the iPhone app’s rules, then the app itself in a window on the Mac. It needs Xcode but no Simulator, and doesn’t ask for Photos.
- `npm run test:windows`: installs the setup file on a Windows computer, clicks through the app, updates and uninstalls it. Only for a computer that is there for testing.
- After changing `public/` or `server/`, quit and reopen Diabord. After changing `app/` or `finder/`, run `npm run build`; macOS then asks about Photos again.
- Try changes with made-up videos: `npm run demo` in the browser. For the Mac app, `node test/fake-photos.js` prints what to put in `DIABORD_PHOTOS`; give it its own `DIABORD_DATA` folder too.
- Playing a video makes Photos download all of it from iCloud, so don’t test by clicking through real ones.

Diabord’s own server answers only the computer it runs on. It makes a new key each time it opens and keeps it in memory, so other programs can’t read your data or see your videos through Diabord.

Each release is one commit here. Work between releases happens elsewhere, so open an issue before a large change.
