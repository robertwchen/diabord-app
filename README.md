<h1><img src="docs/icon.png" width="64" align="absmiddle" alt=""> Diabord</h1>

Keep every diabolo trick you’re taught. Diabord finds the diabolo videos on your computer, you say which trick each one shows, and the ones you’re working on stay in one list.

### [Download for Mac](https://github.com/robertwchen/diabord-app/releases/latest/download/Diabord.dmg)

macOS 14 or newer, 60 MB. Finds your videos in Photos.

### [Download for Windows](https://github.com/robertwchen/diabord-app/releases/latest/download/Diabord-Setup.exe)

Windows 10 or 11, 180 MB. Finds your videos in your folders and in iCloud Photos.

Free, no account, no ads. To tell someone about it, send them [robertwchen.github.io/diabord-app](https://robertwchen.github.io/diabord-app/): that page offers the right download by itself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/working-on-dark.png">
  <img src="docs/working-on.png" alt="Working on: a short list of tricks with their tutorials, and what’s up next">
</picture>

## Set it up on a Mac

1. Open the download and drag **Diabord** into **Applications**.
2. Open Diabord. Your Mac refuses the first time, because Apple hasn’t checked this app yet. Click **Done**, then go to **System Settings**, **Privacy & Security**, scroll down and click **Open Anyway**.
3. Click **Look in Photos**. When your Mac asks, choose **Allow Full Access**.
4. Your diabolo videos show up. Click one and type which trick it is.

Are your videos only on your iPhone? Turn on iCloud Photos on the iPhone and on the Mac, and they show up by themselves.

## Set it up on Windows

1. Open **Diabord-Setup.exe**. Windows warns you, because this app isn’t signed yet. Click **More info**, then **Run anyway**.
2. Diabord opens by itself. Click **Look for videos**. It looks in Pictures and Videos. Are yours somewhere else? Click **Add a folder**.
3. Your diabolo videos show up. Click one and type which trick it is.

Are your videos only on your phone?

- **iPhone:** get [iCloud for Windows](https://support.apple.com/en-us/103232) from the Microsoft Store and turn on Photos in it. Then right-click the folder iCloud Photos in File Explorer and choose **Always keep on this device**, so the videos are really on your PC.
- **Android:** connect the phone with a cable and copy the videos into Pictures or Videos.

## What’s in it

- **Working on**: the tricks you’re practicing, and what’s up next.
- **Videos**: every diabolo video it found, by month. Search by trick, person, note or date.
- **Tricks**: a 2D roadmap with 41 video tutorials, in English and Chinese, and your own tricks.
- **Learned**: what you’ve ticked off.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/taught-to-me-dark.png">
  <img src="docs/taught-to-me.png" alt="Taught to me: videos by month, each with the trick and the person who taught it">
</picture>

The tutorials in these pictures are real, by Diabolo Classroom. Mei, Jun and Noa are made up, and their videos are drawn.

## Questions

**Do my videos get uploaded or changed?** No. They stay in Photos or in their folders. Diabord only keeps the names, people and notes you type, on your own computer, and on a Mac also in your own iCloud Drive if you turn that on. More in [Privacy](docs/privacy.md).

**It missed a video, or found a wrong one.** Click **Add a video** at the top of Videos and pick it yourself. Take a wrong one out with **Not a diabolo video**. The recognizer has only learned from one player so far, so it will miss some, on Windows a few more than on a Mac.

**Is there an iPhone app?** Not to download yet. An early one is in this repository, and you can [build it yourself](docs/build.md#on-your-iphone).

**An Android app?** Not yet.

**Windows won’t let me open it, and there is no “Run anyway”.** Some newer PCs have Smart App Control on, which blocks every app that isn’t signed. Diabord can’t run there until it is.

**On Windows a video doesn’t play.** iPhones film in a format called HEVC, and some PCs can’t show it. Diabord then offers to open it in your own video player.

**How do I update?** Download it again and replace the old one. On Windows, just open the new one. Everything you typed stays. A Mac may ask about Open Anyway and Photos again.

**How do I move to a new computer?** See [Your data](docs/privacy.md#moving-to-a-new-mac).

**How do I remove it?** On a Mac, drag Diabord to the Trash. On Windows, uninstall it under Settings, Apps. What you typed stays, in `~/Library/Application Support/Diabord` or `%APPDATA%\Diabord`, until you delete that folder too. Your videos stay where they are.

**Something is wrong.** [Tell us here](https://github.com/robertwchen/diabord-app/issues/new), with a picture if you can. Everyone can see it, so leave out what you want to keep private.

## Build it yourself

If you’d rather not run a download, or want to change something: [docs/build.md](docs/build.md). It also has a text you can paste to an AI assistant that sets it up for you.

[MIT license](LICENSE). The tutorials are by [Diabolo Classroom 閃鈴教室](https://www.youtube.com/@diaboloclassroom). Diabord only links to them and isn’t connected to the channel.
