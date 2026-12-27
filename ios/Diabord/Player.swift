// Plays one video from Photos. Nothing is fetched from iCloud until it is needed, and a long one only after a tap.
import AVKit
import SwiftUI

struct Player: View {
  @Environment(Finder.self) private var finder
  let clip: Clip
  var loop = false  // Muted and over and over, for naming. Otherwise it waits for a tap and has the usual controls.
  @State private var player = AVPlayer()
  @State private var stage = Stage.waiting
  @State private var slow = false
  @State private var paused = false
  private enum Stage: Equatable {
    case waiting
    case getting(Double)
    case playing
    case failed(String)
  }
  private static let long = 180.0, megabytes = 1.3  // Per second. Measured on iPhone 1080p videos.

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      ZStack {
        Picture(photo: clip.photo, side: 900)
        if stage == .playing {
          Film(player: player, controls: !loop)
          if loop {
            Button {
              paused.toggle()
              paused ? player.pause() : play()
            } label: {
              Color.clear.contentShape(.rect)
            }.buttonStyle(.plain).accessibilityLabel(paused ? "Play" : "Pause")
          }
        }
        cover
      }
      .aspectRatio(max(0.5, Double(clip.width) / Double(max(clip.height, 1))), contentMode: .fit).background(.black).clipShape(
        .rect(cornerRadius: 14)
      ).frame(maxWidth: .infinity)
      if stage == .playing {
        Button(slow ? "Full speed" : "Half speed") {
          slow.toggle()
          if player.rate > 0 || !paused { play() }
        }.font(.subheadline).foregroundStyle(Color.link).buttonStyle(.plain).frame(minHeight: 30).contentShape(.rect)
      }
    }
    .task(id: clip.id) {
      if loop, clip.photo != nil, clip.seconds <= Self.long {
        try? await Task.sleep(for: .milliseconds(300))
        if !Task.isCancelled { await get() }
      }
    }
    .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.didPlayToEndTimeNotification)) { n in
      guard let item = n.object as? AVPlayerItem, item === player.currentItem else { return }
      player.seek(to: .zero)
      play()
    }
    .onDisappear { player.pause() }
  }

  @ViewBuilder private var cover: some View {
    if clip.photo == nil {
      note("Not in this iPhone’s Photos")
    } else {
      switch stage {
      case .waiting:
        if !loop || clip.seconds > Self.long {
          start(clip.seconds > Self.long ? "Play \(clip.seconds.clock), about \(Int(clip.seconds * Self.megabytes / 100) * 100) MB" : nil)
        }
      case .getting(let p): note(p > 0 && p < 1 ? "Getting it from iCloud, \(Int(p * 100))%" : "Getting it from iCloud…")
      case .failed(let why):
        VStack(spacing: 12) {
          note(why)
          start("Try again")
        }
      case .playing:
        if paused {
          Image(systemName: "play.fill").font(.title).foregroundStyle(.white).padding(20).background(.black.opacity(0.45), in: .circle)
            .allowsHitTesting(false).accessibilityHidden(true)
        }
      }
    }
  }
  private func note(_ t: String) -> some View {
    Text(t).font(.footnote).multilineTextAlignment(.center).foregroundStyle(.white).padding(.horizontal, 12).padding(.vertical, 7)
      .background(.black.opacity(0.65), in: .rect(cornerRadius: 9)).padding(12)
  }
  private func start(_ label: String?) -> some View {
    Button {
      Task { await get() }
    } label: {
      ZStack {
        Color.clear
        HStack(spacing: 8) {
          Image(systemName: "play.fill")
          if let label { Text(label).font(.subheadline.weight(.medium)) }
        }.font(label == nil ? .title : .body).foregroundStyle(.white).padding(label == nil ? 20 : 13).background(
          .black.opacity(0.5), in: .capsule)
      }.contentShape(.rect)
    }.buttonStyle(.plain).accessibilityLabel(label ?? "Play")
  }

  private func get() async {
    guard let id = clip.photo else { return }
    stage = .getting(0)
    do {
      let item = try await finder.photos.film(id) { p in Task { @MainActor in if case .getting = stage { stage = .getting(p) } } }
      guard !Task.isCancelled else { return }
      player.replaceCurrentItem(with: item)
      player.isMuted = loop
      paused = false
      stage = .playing
      play()
    } catch { if !Task.isCancelled { stage = .failed(error.localizedDescription) } }
  }
  private func play() {
    player.defaultRate = slow ? 0.5 : 1
    player.play()
  }
}

private struct Film: UIViewControllerRepresentable {
  let player: AVPlayer, controls: Bool
  func makeUIViewController(context: Context) -> AVPlayerViewController {
    let c = AVPlayerViewController()
    c.player = player
    c.showsPlaybackControls = controls
    c.view.backgroundColor = .clear
    c.view.isUserInteractionEnabled = controls
    return c
  }
  func updateUIViewController(_ c: AVPlayerViewController, context: Context) {}
}
