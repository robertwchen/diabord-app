// Made-up videos, to look around without Photos. Starts with the launch argument -demo, only in test builds.
#if DEBUG
  import AVFoundation
  import SwiftUI

  struct Demo: PhotoSource {
    static let on = ProcessInfo.processInfo.arguments.contains("-demo")
    private static let videos: [Found] = {
      let midnight = Calendar.current.startOfDay(for: .now)
      var out: [Found] = []
      for (n, count) in [(2, 6), (5, 4), (9, 7), (16, 3), (24, 5), (38, 6), (52, 4)] {
        for k in 0..<count {
          let wide = k == 4, seconds = k == 5 ? 240 : 4 + (n + k * 3) % 9
          out.append(
            Found(
              id: "demo-\(n)-\(k)", at: midnight.addingTimeInterval(Double(65000 + k * 400 - n * 86400)), seconds: Double(seconds),
              width: wide ? 1920 : 1080, height: wide ? 1080 : 1920))
        }
      }
      return out
    }()
    nonisolated(unsafe) private static var asked = !ProcessInfo.processInfo.arguments.contains("-first")
    func access() -> Access { Self.asked ? .all : .unknown }
    func ask() async -> Access {
      Self.asked = true
      return .all
    }
    func all() async -> [Found] { Self.videos }

    /// Someone with two sticks, a string and a diabolo.
    private static func draw(_ g: CGContext, _ size: CGSize, _ n: Int, _ t: Double) {
      let k = size.height / 120, x = size.width / k / 2 + Double(n % 9) - 4, swing = sin(t * 6) * 5, up = Double(n % 26) + sin(t * 3) * 12,
        l = 51 - Double(n % 7) - swing, r = 48 + Double(n % 6) + swing
      func line(_ p: [(Double, Double)], _ w: Double, _ c: UIColor) {
        g.setStrokeColor(c.cgColor)
        g.setLineWidth(w)
        g.setLineCap(.round)
        g.setLineJoin(.round)
        g.addLines(between: p.map { CGPoint(x: $0.0, y: $0.1) })
        g.strokePath()
      }
      g.scaleBy(x: k, y: k)
      g.setFillColor(
        UIColor(hue: [0.42, 0.6, 0.1, 0.26, 0.67][n % 5], saturation: 0.16, brightness: 0.5 + Double(n % 8) / 100, alpha: 1).cgColor)
      g.fill(CGRect(x: 0, y: 0, width: 400, height: 120))
      g.setFillColor(UIColor(white: 0, alpha: 0.2).cgColor)
      g.fill(CGRect(x: 0, y: 92, width: 400, height: 28))
      let body = UIColor(red: 0.12, green: 0.13, blue: 0.15, alpha: 1), stick = UIColor(red: 0.94, green: 0.91, blue: 0.87, alpha: 1)
      line([(x, 47), (x, 70)], 6.4, body)
      line([(x - 5, 102), (x, 70), (x + 6, 102)], 4.4, body)
      line([(x - 11, l + 10), (x, 48), (x + 11, r + 10)], 3.2, body)
      g.setFillColor(body.cgColor)
      g.fillEllipse(in: CGRect(x: x - 5.4, y: 32.1, width: 10.8, height: 10.8))
      line([(x - 11, l + 10), (x - 20, l)], 1.5, stick)
      line([(x + 11, r + 10), (x + 20, r)], 1.5, stick)
      line([(x - 20, l), (x, 88 - up), (x + 20, r)], 0.7, .white)
      g.setFillColor(UIColor(red: 0.78, green: 0.7, blue: 0.93, alpha: 1).cgColor)
      for s in [-1.0, 1] {
        g.move(to: CGPoint(x: x + s * 6, y: 82.6 - up))
        g.addQuadCurve(to: CGPoint(x: x + s, y: 87 - up), control: CGPoint(x: x + s * 1.4, y: 83.6 - up))
        g.addQuadCurve(to: CGPoint(x: x + s * 6, y: 91.4 - up), control: CGPoint(x: x + s * 1.4, y: 90.4 - up))
        g.fillPath()
      }
    }
    private static func look(_ id: String) -> (Found?, Int) {
      (videos.first { $0.id == id }, id.unicodeScalars.reduce(0) { ($0 * 31 + Int($1.value)) % 997 })
    }

    func still(_ id: String, side: CGFloat) async -> UIImage? {
      let (v, n) = Self.look(id),
        size = v.map { $0.width > $0.height } == true ? CGSize(width: 640, height: 360) : CGSize(width: 360, height: 640)
      return UIGraphicsImageRenderer(size: size).image { Self.draw($0.cgContext, size, n, 0) }
    }
    func picture(_ id: String, side: CGFloat) -> AsyncStream<UIImage> {
      AsyncStream { c in
        Task {
          if let i = await still(id, side: side) { c.yield(i) }
          c.finish()
        }
      }
    }

    func film(_ id: String, progress: @escaping @Sendable (Double) -> Void) async throws -> AVPlayerItem {
      let (v, n) = Self.look(id), wide = v.map { $0.width > $0.height } == true, w = wide ? 640 : 360, h = wide ? 360 : 640,
        url = URL.temporaryDirectory.appending(path: "demo-\(n)-\(UUID().uuidString).mp4")
      let writer = try AVAssetWriter(outputURL: url, fileType: .mp4),
        input = AVAssetWriterInput(
          mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h])
      let pixels = AVAssetWriterInputPixelBufferAdaptor(
        assetWriterInput: input,
        sourcePixelBufferAttributes: [
          kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w,
          kCVPixelBufferHeightKey as String: h,
        ])
      writer.add(input)
      writer.startWriting()
      writer.startSession(atSourceTime: .zero)
      for f in 0..<120 {
        while !input.isReadyForMoreMediaData { try await Task.sleep(for: .milliseconds(5)) }
        var b: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pixels.pixelBufferPool!, &b)
        guard let b else { continue }
        CVPixelBufferLockBaseAddress(b, [])
        let g = CGContext(
          data: CVPixelBufferGetBaseAddress(b), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(b),
          space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
        g.translateBy(x: 0, y: CGFloat(h))
        g.scaleBy(x: 1, y: -1)
        Self.draw(g, CGSize(width: w, height: h), n, Double(f) / 30)
        CVPixelBufferUnlockBaseAddress(b, [])
        pixels.append(b, withPresentationTime: CMTime(value: CMTimeValue(f), timescale: 30))
      }
      input.markAsFinished()
      await writer.finishWriting()
      return AVPlayerItem(url: url)
    }

    /// The same made-up names and lists as `npm run demo` on the Mac.
    @MainActor static func fill(_ s: Store) {
      if ProcessInfo.processInfo.arguments.contains("-first") { return }
      s.add(videos.map { ($0, true) })
      let put = { (n: Int, ks: [Int], kind: Kind, trick: String, by: String, note: String) in
        s.name(
          ks.map { "demo-\(n)-\($0)" },
          s.book.trick(trick) == nil ? Draft(en: trick, type: "2D", by: by, note: note) : Draft(trick: trick, by: by, note: note), kind)
      }
      put(2, [0], .how, "D4", "Mei", "Tilt first, then feed.")
      put(2, [2, 3], .me, "D4", "", "")
      put(5, [0], .how, "C9", "Jun", "")
      put(5, [1, 2], .me, "C9", "", "")
      put(9, [0, 1], .how, "C6", "Mei", "")
      put(9, [2, 3, 4], .how, "E3", "Noa", "")
      put(16, [0, 1], .how, "Elevator with a twist", "Jun", "")
      put(24, [0, 1, 2], .how, "A2", "Mei", "")
      put(38, [0, 1, 2, 3], .me, "Park practice", "", "")
      put(52, [0, 1], .how, "D1", "Mei", "")
      put(16, [2], .how, "CC", "Jun", "")
      put(24, [4], .how, "A5", "Mei", "")
      for id in ["A2", "A3", "D1"] { s.move(id, to: .learned) }
      for id in ["E3", "C6", "C9", "D4"] { s.move(id, to: .practicing) }
      for id in ["CC", "A5"] { s.move(id, to: .next) }
      s.edit("D4") { $0.note = "Left stick stays low." }
      s.toast = nil
    }

    /// -screen videos opens one screen at launch. -shots folder opens all of them and saves a picture of each, with -dark in dark.
    @MainActor static func tour(_ s: Store, _ way: Way) async {
      let a = ProcessInfo.processInfo.arguments,
        after = { (k: String) in a.firstIndex(of: k).flatMap { a.indices.contains($0 + 1) ? a[$0 + 1] : nil } }
      let screens: [(String, () -> Void)] = [
        ("working-on", { way.place = .practice }), ("videos", { way.place = .videos }), ("tricks", { way.place = .tricks }),
        ("learned", { way.place = .learned }),
        (
          "settings",
          {
            way.place = .practice
            way.open(.settings)
          }
        ),
        (
          "trick",
          {
            way.place = .practice
            way.open(.trick("D4"))
          }
        ),
        (
          "tutorial",
          {
            way.place = .practice
            way.open(.trick("A4"))
          }
        ),
        (
          "name",
          {
            way.place = .videos
            way.open(.name(["demo-2-1"], among: s.book.videos(.name).map(\.id)))
          }
        ),
        (
          "wide",
          {
            way.place = .videos
            way.open(.name(["demo-2-4"], among: s.book.videos(.name).map(\.id)))
          }
        ),
        (
          "several",
          {
            way.place = .videos
            way.open(.name(["demo-5-3", "demo-9-5"], among: []))
          }
        ),
        (
          "toast",
          {
            way.place = .practice
            s.move("C6", to: .learned)
          }
        ),
      ]
      try? await Task.sleep(for: .milliseconds(600))
      #if WALK
        if a.contains("-walk") { return await Walk.run(s, way) }
      #endif
      if let one = after("-screen") { screens.first { $0.0 == one }?.1() }
      guard let to = after("-shots") else { return }
      UIView.setAnimationsEnabled(false)  // They stand still in a window that is behind others.
      let awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "Taking pictures")
      defer { ProcessInfo.processInfo.endActivity(awake) }
      do {
        let theme = a.contains("-dark") ? Theme.dark : .light
        s.settings { $0.theme = theme }
        for (name, open) in screens {
          withTransaction(\.disablesAnimations, true) {
            way.paths = [:]
            open()
          }
          try? await Task.sleep(for: .milliseconds(1300))
          guard
            let w = UIApplication.shared.connectedScenes.compactMap({
              ($0 as? UIWindowScene)?.keyWindow ?? ($0 as? UIWindowScene)?.windows.first
            }).first
          else { continue }
          let png = UIGraphicsImageRenderer(bounds: w.bounds).pngData { _ in w.drawHierarchy(in: w.bounds, afterScreenUpdates: true) }
          try? png.write(to: URL(filePath: to).appending(path: "\(name)-\(theme.rawValue).png"))
          if s.toast != nil { s.undo() }
        }
      }
      exit(0)
    }
  }
#endif
