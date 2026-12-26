// Makes the small videos in this folder, on a Mac: swift test/windows/make-videos.swift test/windows
// wide.mp4 and upright.mov: a stick figure, once as phones used to save videos (H.264, mp4) and once as an iPhone does now (HEVC, mov, upright by turning it).
// player.mp4: someone drawn well enough that the recognizer is sure it is diabolo.
import AVFoundation
import CoreGraphics

func draw(_ g: CGContext, _ w: CGFloat, _ h: CGFloat, _ t: CGFloat, _ tone: CGFloat) {
  g.setFillColor(CGColor(red: tone * 0.55, green: tone * 0.62, blue: tone * 0.55, alpha: 1)); g.fill(CGRect(x: 0, y: 0, width: w, height: h))
  g.setFillColor(CGColor(gray: 0.3, alpha: 1)); g.fill(CGRect(x: 0, y: 0, width: w, height: h * 0.24))
  let s = h / 120, x = w / 2, up = (sin(t * 5) + 1) * 14, ink = CGColor(gray: 0.12, alpha: 1)
  func line(_ p: [CGPoint], _ width: CGFloat, _ c: CGColor) { g.setStrokeColor(c); g.setLineWidth(width * s); g.setLineCap(.round); g.addLines(between: p.map { CGPoint(x: x + $0.x * s, y: h - $0.y * s) }); g.strokePath() }
  line([.init(x: 0, y: 47), .init(x: 0, y: 70)], 6.4, ink); line([.init(x: 0, y: 70), .init(x: -5, y: 102)], 4.4, ink); line([.init(x: 0, y: 70), .init(x: 6, y: 102)], 4.4, ink)
  line([.init(x: 0, y: 48), .init(x: -11, y: 61)], 3.2, ink); line([.init(x: 0, y: 48), .init(x: 11, y: 60)], 3.2, ink)
  g.setFillColor(ink); g.fillEllipse(in: CGRect(x: x - 5.4 * s, y: h - 43 * s, width: 10.8 * s, height: 10.8 * s))
  let white = CGColor(gray: 1, alpha: 1)
  line([.init(x: -11, y: 61), .init(x: -20, y: 51)], 1.5, white); line([.init(x: 11, y: 60), .init(x: 20, y: 50)], 1.5, white)
  line([.init(x: -20, y: 51), .init(x: 0, y: 88 - up), .init(x: 20, y: 50)], 0.7, white)
  g.setFillColor(CGColor(red: 0.6, green: 0.4, blue: 0.95, alpha: 1))
  for side in [-1.0, 1.0] { let y = h - (87 - up) * s; g.beginPath(); g.move(to: CGPoint(x: x, y: y)); g.addLine(to: CGPoint(x: x + side * 7 * s, y: y + 5 * s)); g.addLine(to: CGPoint(x: x + side * 7 * s, y: y - 5 * s)); g.fillPath() }
}

/** A person throwing a pink diabolo, outside. */
func player(_ g: CGContext, _ w: CGFloat, _ h: CGFloat, _ t: CGFloat) {
  func hex(_ n: Int) -> CGColor { CGColor(red: CGFloat(n >> 16) / 255, green: CGFloat(n >> 8 & 255) / 255, blue: CGFloat(n & 255) / 255, alpha: 1) }
  g.translateBy(x: 0, y: h); g.scaleBy(x: 1, y: -1); g.setLineCap(.round); g.setLineJoin(.round)
  g.drawLinearGradient(CGGradient(colorsSpace: nil, colors: [hex(0xbcd3e6), hex(0xffffff)] as CFArray, locations: nil)!, start: .zero, end: CGPoint(x: 0, y: h), options: [])
  g.setFillColor(hex(0xb59a72)); g.fill(CGRect(x: 0, y: h * 0.478, width: w, height: h))
  let T = min(h, w * 1.6) * 0.747, x = w / 2, top = h * 0.96 - T, sway = sin(t * 3) * 0.012, up = sin(t * 5) * 0.03
  func line(_ p: [(CGFloat, CGFloat)], _ width: CGFloat, _ c: Int) { g.setStrokeColor(hex(c)); g.setLineWidth(width * T); g.addLines(between: p.map { CGPoint(x: x + $0.0 * T, y: top + $0.1 * T) }); g.strokePath() }
  func dot(_ a: CGFloat, _ b: CGFloat, _ r: CGFloat, _ c: Int) { g.setFillColor(hex(c)); g.fillEllipse(in: CGRect(x: x + (a - r) * T, y: top + (b - r) * T, width: 2 * r * T, height: 2 * r * T)) }
  line([(-0.02, 0.5), (-0.08, 0.75), (-0.09, 0.97)], 0.075, 0x20242c); line([(0.02, 0.5), (0.08, 0.75), (0.1, 0.97)], 0.075, 0x20242c)
  line([(0, 0.2), (0, 0.5)], 0.16, 0x2f7d4a)
  let l = (-0.227 - sway, 0.31 - up / 2), q = (0.227 + sway, 0.3 + up / 2), a = (l.0 - 0.06, l.1 - 0.13), b = (q.0 + 0.06, q.1 - 0.13), d = (-0.033 + sway, 0.346 + up)
  line([(-0.07, 0.2), (-0.15, 0.36), l], 0.05, 0x2f7d4a); line([(0.07, 0.2), (0.15, 0.36), q], 0.05, 0x2f7d4a)
  dot(0, 0.06, 0.063, 0x2a211c); dot(0, 0.08, 0.06, 0xd9a98a); dot(l.0, l.1, 0.024, 0xd9a98a); dot(q.0, q.1, 0.024, 0xd9a98a)
  line([l, a], 0.014, 0xc9c9c9); line([q, b], 0.014, 0xc9c9c9); line([a, d, b], 0.006, 0xffe14a)
  g.translateBy(x: x + d.0 * T, y: top + d.1 * T); g.rotate(by: 0.3); g.setFillColor(hex(0xe8439b)); let r = 0.054 * T
  for s in [-1.0, 1.0] {
    g.move(to: CGPoint(x: 0, y: -r * 0.15)); g.addQuadCurve(to: CGPoint(x: s * r, y: -r * 0.8), control: CGPoint(x: s * r * 0.5, y: -r * 0.2)); g.addLine(to: CGPoint(x: s * r, y: r * 0.8))
    g.addQuadCurve(to: CGPoint(x: 0, y: r * 0.15), control: CGPoint(x: s * r * 0.5, y: r * 0.2)); g.fillPath()
  }
  g.setFillColor(hex(0xdddddd)); g.fill(CGRect(x: -r * 0.12, y: -r * 0.17, width: r * 0.24, height: r * 0.34))
}

func make(_ url: URL, _ codec: AVVideoCodecType, _ type: AVFileType, turned: Bool = false, seconds: Double, w: Int = 480, h: Int = 270, rate: Int = 90_000, apple: String? = nil, _ paint: (CGContext, CGFloat, CGFloat, CGFloat) -> Void) async throws {
  try? FileManager.default.removeItem(at: url)
  let out = try AVAssetWriter(outputURL: url, fileType: type)
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: codec, AVVideoWidthKey: w, AVVideoHeightKey: h, AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: rate]])
  if turned { input.transform = CGAffineTransform(rotationAngle: .pi / 2) }
  let frames = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h])
  if let apple { let m = AVMutableMetadataItem(); m.keySpace = .quickTimeMetadata; m.key = "com.apple.quicktime.creationdate" as NSString; m.value = apple as NSString; out.metadata = [m] }
  out.add(input); out.startWriting(); out.startSession(atSourceTime: .zero)
  for n in 0..<Int(seconds * 15) {
    while !input.isReadyForMoreMediaData { try await Task.sleep(for: .milliseconds(5)) }
    var b: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, frames.pixelBufferPool!, &b); CVPixelBufferLockBaseAddress(b!, [])
    let g = CGContext(data: CVPixelBufferGetBaseAddress(b!), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(b!), space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    if turned { g.translateBy(x: CGFloat(w), y: 0); g.rotate(by: .pi / 2) }
    paint(g, CGFloat(turned ? h : w), CGFloat(turned ? w : h), CGFloat(n) / 15)
    CVPixelBufferUnlockBaseAddress(b!, []); frames.append(b!, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: 15))
  }
  input.markAsFinished(); await out.finishWriting()
  if let e = out.error { throw e }
}
let dir = URL(fileURLWithPath: CommandLine.arguments[1])
try await make(dir.appending(path: "wide.mp4"), .h264, .mp4, seconds: 3) { draw($0, $1, $2, $3, 1) }
try await make(dir.appending(path: "upright.mov"), .hevc, .mov, turned: true, seconds: 4, apple: "2025-10-24T18:30:05-0400") { draw($0, $1, $2, $3, 0.8) }
try await make(dir.appending(path: "player.mp4"), .h264, .mp4, seconds: 5, w: 270, h: 480, rate: 120_000, player)
