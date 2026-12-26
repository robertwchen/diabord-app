# Privacy and your data

Short version: everything stays on your Mac. There is no account, no tracking, and nobody but you gets to see what you type.

## What Diabord can see

- **Photos:** with Full Access it can see your whole library. It looks only at videos: their preview picture, date, size and length. It plays the ones you open. All of this happens on your Mac.
- **What it never does:** edit, move, delete or upload anything in Photos.
- **The one thing it can add:** if you turn on the practice album in Settings, it puts your teaching videos in an album called “Diabolo: practicing”. This is off to begin with.

You can take the access away at any time: System Settings, Privacy & Security, Photos.

## What goes over the internet

- **YouTube:** tutorials show their picture from YouTube, get their title there when you paste a link, and play from youtube-nocookie.com. So YouTube sees your internet address when you look at them, like on any website.
- **iCloud:** when you open a video that isn’t on your Mac, Photos itself gets it from your iCloud.

Nothing else. Diabord doesn’t look for updates and doesn’t report anything.

## Where your data is

In `~/Library/Application Support/Diabord/data`, as `diabord.db` (in the app: Settings, Show in Finder). It holds the tricks, people, notes and dates you typed, and which video each one belongs to. The videos are not in it.

A copy goes into `backups` next to it when Diabord opens, every 5 minutes if something changed, and when you quit. It keeps the newest 48, plus the last one of each of 60 days. These copies are on the same Mac, so use Time Machine or another backup as well.

If the data is ever missing or damaged, Diabord brings back the newest good copy and says so. To go back yourself: quit Diabord, rename `diabord.db`, copy the one you want from `backups` to its place, name it `diabord.db`, and open Diabord.

### Moving to a new Mac

1. Quit Diabord on the old Mac.
2. Copy the folder `~/Library/Application Support/Diabord` to the same place on the new one.
3. Open Diabord there.

Videos get another ID on every Mac. Diabord finds yours again by the ID Apple shares between devices, or else by when they were filmed, their size and their length. It waits for videos that haven’t arrived from iCloud yet. This was tested with made-up Photos, not on a second Mac yet, so keep the old one until you’ve checked.

### Deleting everything

Drag Diabord to the Trash and delete `~/Library/Application Support/Diabord`. Your videos stay in Photos.

## The iPhone app

It works the same way: it looks at Photos on the iPhone, keeps what you type on the iPhone, and uses the internet only for YouTube and iCloud.
