<img src="docs/icon.png" width="88" alt="">

# Diabord

Keep every diabolo trick you’re taught. Diabord finds the diabolo videos in your Photos, you say which trick each one shows, and the ones you’re working on stay in one list.

### [Download Diabord for Mac](https://github.com/robertwchen/diabord-app/releases/latest/download/Diabord.dmg)

macOS 14 or newer, 60 MB. Free, no account, no ads.

![Working on: a short list of tricks, each with a picture from its video](docs/working-on.png)

## Set it up

1. Open the download and drag **Diabord** into **Applications**.
2. Open Diabord. Your Mac refuses the first time, because Apple hasn’t checked this app yet. Click **Done**, then go to **System Settings**, **Privacy & Security**, scroll down and click **Open Anyway**.
3. Click **Look in Photos**. When your Mac asks, choose **Allow Full Access**.
4. Your diabolo videos show up. Click one and type which trick it is.

Are your videos only on your iPhone? Turn on iCloud Photos on the iPhone and on the Mac, and they show up by themselves.

## What’s in it

- **Working on**: the tricks you’re practicing, and what’s up next.
- **Videos**: every diabolo video it found, by month. Search by trick, person, note or date.
- **Tricks**: a 2D roadmap with 41 video tutorials, in English and Chinese, and your own tricks.
- **Learned**: what you’ve ticked off.

![Videos in the dark theme, by month, with the trick and the person who taught it](docs/videos-dark.png)

The people and videos in these pictures are made up.

## Questions

**Do my videos get uploaded or changed?** No. They stay in Photos. Diabord only keeps the names, people and notes you type, on your own Mac. More in [Privacy](docs/privacy.md).

**It missed a video, or found a wrong one.** Click **Add a video** at the top of Videos and pick it yourself. Take a wrong one out with **Not a diabolo video**. The recognizer has only learned from one player so far, so it will miss some.

**Is there an iPhone app?** Not to download yet. An early one is in this repository, and you can [build it yourself](docs/build.md#on-your-iphone).

**Windows or Android?** Not yet.

**How do I update?** Download it again and replace the old one. Everything you typed stays. Your Mac may ask about Open Anyway and Photos again.

**How do I move to a new Mac?** See [Your data](docs/privacy.md#moving-to-a-new-mac).

**How do I remove it?** Drag Diabord to the Trash. What you typed stays in `~/Library/Application Support/Diabord` until you delete that folder too. Your videos stay in Photos.

**Something is wrong.** [Tell us here](https://github.com/robertwchen/diabord-app/issues/new), with a picture if you can. Everyone can see it, so leave out what you want to keep private.

## Build it yourself

If you’d rather not run a download, or want to change something: [docs/build.md](docs/build.md). It also has a text you can paste to an AI assistant that sets it up for you.

[MIT license](LICENSE). The tutorials are by [Diabolo Classroom 閃鈴教室](https://www.youtube.com/@diaboloclassroom). Diabord only links to them and isn’t connected to the channel.
