# Privacy and your data

Short version: everything stays on your computer, unless you turn on a copy in your own iCloud Drive (on a Mac). There is no account, no tracking, and nobody but you gets to see what you type.

## What Diabord can see on a Mac

- **Photos:** with Full Access it can see your whole library. It looks only at videos: their preview picture, date, size and length. It plays the ones you open. All of this happens on your Mac.
- **What it never does:** edit, move, delete or upload anything in Photos.
- **Show in Photos:** this link under a video opens Photos at that video. The first time, your Mac asks whether Diabord may control Photos. Diabord uses that only for this link.
- **The one thing it can add:** if you turn on the practice album in Settings, it puts your teaching videos in an album called “Diabolo: practicing”. This is off to begin with.

You can take the access away at any time: System Settings, Privacy & Security, Photos.

## What Diabord can see on Windows

- **Your folders:** it looks for video files in Pictures, Videos and the folders you add (Settings, Folders), and in the folders inside them. It reads their date, size and length, takes one preview picture from each, and plays the ones you open. All of this happens on your PC.
- **What it never does:** edit, move, delete or upload a video.
- **Videos that are only in iCloud or OneDrive** are left alone. Diabord tells you how many there are, but never downloads them.

## What goes over the internet

- **YouTube:** tutorials show their picture from YouTube, get their title there when you paste a link, and play from youtube-nocookie.com. So YouTube sees your internet address when you look at them, like on any website.
- **iCloud, on a Mac:** when you open a video that isn’t on your Mac, Photos itself gets it from your iCloud.
- **iCloud Drive, on a Mac:** only if you turn on **Copy in iCloud Drive** in Settings. Then your names and notes are in your iCloud too. This is off to begin with.

Nothing else. Diabord doesn’t look for updates and doesn’t report anything.

## Where your data is

On a Mac in `~/Library/Application Support/Diabord/data`, on Windows in `%APPDATA%\Diabord\data`, as `diabord.db` (in the app: Settings, Show in Finder or Show in File Explorer). It holds the tricks, people, notes and dates you typed, and which video each one belongs to. The videos are not in it.

A copy goes into `backups` next to it when Diabord opens, every 5 minutes if something changed, and when you quit. It keeps the newest 48, plus the last one of each of 60 days. These copies are on the same computer, so on a Mac turn on the one below as well, and on Windows back up that folder yourself. On Windows, small preview pictures are kept in `%LOCALAPPDATA%\Diabord`; they can be made again.

### A copy in iCloud Drive, on a Mac

Turn on **Copy in iCloud Drive** in Settings. Diabord then also puts each new copy in the folder “Diabord” in your iCloud Drive, and keeps the newest 10, plus the last one of each of 30 days. Your Mac may ask whether Diabord may use iCloud Drive. Your videos are not in it. Turning it off leaves the copies there. The steps to get everything back are in the folder too, in “How to get it back.txt”.

If the data is ever missing or damaged, Diabord brings back the newest good copy and says so. To go back yourself: quit Diabord, rename `diabord.db`, copy the one you want from `backups` to its place, name it `diabord.db`, and open Diabord.

### Moving to a new Mac

1. Quit Diabord on the old Mac.
2. Copy the folder `~/Library/Application Support/Diabord` to the same place on the new one.
3. Open Diabord there.

Is the old Mac gone? With **Copy in iCloud Drive** turned on, follow “How to get it back.txt” in the folder “Diabord” in iCloud Drive.

Videos get another ID on every Mac. Diabord finds yours again by the ID Apple shares between devices, or else by when they were filmed, their size and their length. It waits for videos that haven’t arrived from iCloud yet. This was tested with made-up Photos, not on a second Mac yet, so keep the old one until you’ve checked.

### Moving to a new PC

1. Close Diabord on the old PC.
2. Copy the folder `%APPDATA%\Diabord` to the same place on the new one, and your videos too.
3. Open Diabord there.

A video is recognized by what is in its file, so it keeps its name in any folder and under any file name. If you edit or convert it, it counts as a new one. Moving from a Mac to a PC, or back, doesn’t work yet.

### Deleting everything

On a Mac, drag Diabord to the Trash and delete `~/Library/Application Support/Diabord`, and the folder “Diabord” in iCloud Drive if you turned that on. On Windows, uninstall Diabord and delete `%APPDATA%\Diabord`. Your videos stay where they are.

## The iPhone app

It works the same way: it looks at Photos on the iPhone, keeps what you type on the iPhone, and uses the internet only for YouTube and iCloud.
