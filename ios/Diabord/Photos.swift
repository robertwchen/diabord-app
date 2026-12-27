// Reads videos from this iPhone's Photos, and spots the diabolo ones. Nothing in Photos is ever changed.
import AVFoundation
import Observation
import Photos
import UIKit
import Vision

enum Access { case unknown, all, some, none }

/// Where the videos come from: Photos, or made-up ones to look around with (Demo.swift).
protocol PhotoSource: Sendable {
  func access() -> Access
  func ask() async -> Access
  func all() async -> [Found]
  /// A preview picture: often a rough one first, then a sharp one.
  func picture(_ id: String, side: CGFloat) -> AsyncStream<UIImage>
  func still(_ id: String, side: CGFloat) async -> UIImage?
  func film(_ id: String, progress: @escaping @Sendable (Double) -> Void) async throws -> AVPlayerItem
}

struct NoVideo: LocalizedError { let errorDescription: String? }

struct ApplePhotos: PhotoSource {
  private static func read(_ s: PHAuthorizationStatus) -> Access {
    switch s {
    case .authorized: .all
    case .limited: .some
    case .notDetermined: .unknown
    default: .none
    }
  }
  func access() -> Access { Self.read(PHPhotoLibrary.authorizationStatus(for: .readWrite)) }
  func ask() async -> Access { Self.read(await PHPhotoLibrary.requestAuthorization(for: .readWrite)) }

  static func found(_ a: PHAsset) -> Found {
    Found(id: a.localIdentifier, at: a.creationDate ?? .distantPast, seconds: a.duration, width: a.pixelWidth, height: a.pixelHeight)
  }
  func all() async -> [Found] {
    await Task.detached {
      let o = PHFetchOptions()
      o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
      var out: [Found] = []
      PHAsset.fetchAssets(with: .video, options: o).enumerateObjects { a, _, _ in out.append(Self.found(a)) }
      return out
    }.value
  }
  private func asset(_ id: String) -> PHAsset? { PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject }

  func picture(_ id: String, side: CGFloat) -> AsyncStream<UIImage> {
    AsyncStream { c in
      guard let a = asset(id) else { return c.finish() }
      let o = PHImageRequestOptions()
      o.isNetworkAccessAllowed = true
      o.deliveryMode = .opportunistic
      o.resizeMode = .fast
      let n = PHImageManager.default().requestImage(
        for: a, targetSize: CGSize(width: side, height: side), contentMode: .aspectFill, options: o
      ) { img, info in
        if let img { c.yield(img) }
        if info?[PHImageResultIsDegradedKey] as? Bool != true { c.finish() }
      }
      c.onTermination = { _ in PHImageManager.default().cancelImageRequest(n) }
    }
  }
  func still(_ id: String, side: CGFloat) async -> UIImage? {
    guard let a = asset(id) else { return nil }
    let o = PHImageRequestOptions()
    o.isNetworkAccessAllowed = true
    o.deliveryMode = .highQualityFormat
    o.resizeMode = .fast  // One answer only.
    return await withCheckedContinuation { c in
      PHImageManager.default().requestImage(for: a, targetSize: CGSize(width: side, height: side), contentMode: .aspectFit, options: o) {
        img, _ in c.resume(returning: img)
      }
    }
  }
  func film(_ id: String, progress: @escaping @Sendable (Double) -> Void) async throws -> AVPlayerItem {
    guard let a = asset(id) else { throw NoVideo(errorDescription: "This video isn’t in Photos any more.") }
    let o = PHVideoRequestOptions()
    o.isNetworkAccessAllowed = true
    o.deliveryMode = .automatic
    o.progressHandler = { p, _, _, _ in progress(p) }
    return try await withCheckedThrowingContinuation { c in
      PHImageManager.default().requestPlayerItem(forVideo: a, options: o) { item, info in
        if let item {
          c.resume(returning: item)
        } else {
          c.resume(throwing: (info?[PHImageErrorKey] as? Error) ?? NoVideo(errorDescription: "Photos couldn’t get this video from iCloud."))
        }
      }
    }
  }
}

/// Goes through Photos and adds the diabolo videos, newest first. Never looks at the same video twice.
@MainActor @Observable final class Finder {
  private(set) var access: Access
  private(set) var progress: (done: Int, of: Int)?
  @ObservationIgnored let photos: PhotoSource
  @ObservationIgnored private let store: Store
  @ObservationIgnored private let model: Model?
  @ObservationIgnored private var busy = false
  @ObservationIgnored private var again = false
  @ObservationIgnored private var checked: Set<String>
  private var file: URL { store.disk.dir.appending(path: "checked.json") }

  init(store: Store, photos: PhotoSource, model: Data?) {
    self.store = store
    self.photos = photos
    self.model = model.flatMap { try? JSONDecoder().decode(Model.self, from: $0) }
    access = photos.access()
    checked = (try? JSONDecoder().decode(Set<String>.self, from: Data(contentsOf: store.disk.dir.appending(path: "checked.json")))) ?? []
  }

  func allow() async {
    access = await photos.ask()
    await look()
  }

  func look() async {
    access = photos.access()
    guard access == .all || access == .some else { return }
    if busy {
      again = true
      return
    }
    busy = true
    repeat {
      again = false
      await pass()
    } while again
    busy = false
  }

  /// One picture at a time, on a queue of its own. Vision waits while it works, and several waiting at once would block each other forever.
  private nonisolated static let line = DispatchQueue(label: "diabord.finder", qos: .utility)
  private nonisolated static func score(_ picture: CGImage?, _ model: Model) async -> Float? {
    guard let picture else { return nil }
    return await withCheckedContinuation { c in line.async { c.resume(returning: model.score(VNImageRequestHandler(cgImage: picture))) } }
  }

  /// Scores for the preview pictures of these videos. Six at a time, so a long session doesn't fill the memory.
  private nonisolated static func scores(_ ids: [String], _ photos: PhotoSource, _ model: Model) async -> [String: Float] {
    await withTaskGroup(of: (String, Float?).self) { group in
      var out: [String: Float] = [:], rest = ids[...]
      let next = { (g: inout TaskGroup<(String, Float?)>) in
        if let id = rest.popFirst() { g.addTask { (id, await score(photos.still(id, side: 640)?.cgImage, model)) } }
      }
      for _ in 0..<6 { next(&group) }
      while let (id, s) = await group.next() {
        out[id] = s
        next(&group)
      }
      return out
    }
  }

  private func pass() async {
    let all = await photos.all()
    guard !all.isEmpty else { return }
    store.match(all)
    let here = Set(store.book.videos.compactMap(\.photo))
    var fresh = all.filter { store.book.wants($0) && !checked.contains($0.id) && !here.contains($0.id) }
    guard let model, !fresh.isEmpty else { return }
    let total = fresh.count
    var added = 0
    defer {
      progress = nil
      if added > 0 { store.toast = Toast(text: added == 1 ? "Found 1 new video." : "Found \(added) new videos.", was: nil) }
    }
    while !fresh.isEmpty, !again {
      if total > 60 { progress = (total - fresh.count, total) }
      let part = Array(fresh.prefix(fresh.together()))
      fresh.removeFirst(part.count)
      let scores = await Self.scores(part.map(\.id), photos, model)
      added += store.add(store.book.judge(part, scores))
      checked.formUnion(scores.keys)
      try? JSONEncoder().encode(checked).write(to: file, options: .atomic)
    }
  }
}
