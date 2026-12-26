// Draws the app icon: a see-through lilac diabolo on its string. The first screen draws the same one: LOGO in public/app.js.
import AppKit

let lilac: UInt32 = 0x967ACA, white: UInt32 = 0xFFFFFF
func color(_ hex: UInt32, _ alpha: Double = 1) -> CGColor {
  CGColor(srgbRed: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255, alpha: alpha)
}
func box(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ corner: Double) -> CGPath {
  CGPath(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerWidth: corner, cornerHeight: corner, transform: nil)
}

/// The picture, 100 by 100. A bearing diabolo from the side: two deep round cups, each one solid shape up to the rim, and a short metal axle resting on the string.
func draw(_ g: CGContext, tile: Bool = true) {
  func fill(_ p: CGPath, _ c: CGColor) { g.addPath(p); g.setFillColor(c); g.fillPath() }
  func stroke(_ p: CGPath, _ c: CGColor, _ width: Double) { g.addPath(p); g.setStrokeColor(c); g.setLineWidth(width); g.setLineJoin(.round); g.setLineCap(.round); g.strokePath() }
  if tile {
    fill(box(10, 10, 80, 80, 18), color(white))
    stroke(box(10.5, 10.5, 79, 79, 17.5), color(0xE3E6EB), 1)
  } else { fill(CGPath(rect: CGRect(x: 0, y: 0, width: 100, height: 100), transform: nil), color(white)) } // The iPhone cuts the corners itself.
  let y = 44.0
  for s in [-1.0, 1.0] {
    func p(_ x: Double, _ up: Double) -> CGPoint { CGPoint(x: 50 + s * x, y: y + up) }
    let wall = CGMutablePath()
    wall.move(to: p(4, 5.5)); wall.addCurve(to: p(25, 25), control1: p(8, 7), control2: p(9.5, 25))
    wall.addArc(tangent1End: p(29, 25), tangent2End: p(29, 0), radius: 2.5); wall.addArc(tangent1End: p(29, -25), tangent2End: p(25, -25), radius: 2.5)
    wall.addLine(to: p(25, -25)); wall.addCurve(to: p(4, -5.5), control1: p(9.5, -25), control2: p(8, -7)); wall.closeSubpath()
    // The cup lets light through, a little more toward the rim. A darker middle would make the axle look wide.
    g.saveGState(); g.addPath(wall); g.clip()
    let fade = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: [color(lilac, 0.86), color(lilac, 0.62)] as CFArray, locations: [0, 1])!
    g.drawLinearGradient(fade, start: p(4, 0), end: p(29, 0), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    g.restoreGState()
  }
  fill(CGPath(rect: CGRect(x: 45.5, y: y - 3.6, width: 9, height: 7.2), transform: nil), color(0x8C949E)) // On top of the cups, so its ends stay sharp.
  let string = CGMutablePath()
  string.move(to: CGPoint(x: 41, y: 85)); string.addLine(to: CGPoint(x: 49, y: y - 4)); string.addLine(to: CGPoint(x: 51, y: y - 4)); string.addLine(to: CGPoint(x: 59, y: 85))
  stroke(string, color(0x40454D), 1.8)
}

/// tile: the white tile with round corners. edge: with the empty space around it that a Mac wants.
func png(_ px: Int, tile: Bool = true, edge: Bool = true) -> Data {
  let g = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: (tile ? CGImageAlphaInfo.premultipliedLast : .noneSkipLast).rawValue)!
  let k = Double(px) / (edge ? 100 : 80)
  g.scaleBy(x: k, y: k)
  if !edge { g.translateBy(x: -10, y: -10) }
  draw(g, tile: tile)
  return NSBitmapImageRep(cgImage: g.makeImage()!).representation(using: .png, properties: [:])!
}
/// One file with every size Windows asks for.
func ico(_ sizes: [Int]) -> Data {
  let all = sizes.map { png($0, edge: false) }
  var head = Data(), at = 6 + 16 * all.count
  func add<T: FixedWidthInteger>(_ n: T) { withUnsafeBytes(of: n.littleEndian) { head.append(contentsOf: $0) } }
  add(UInt16(0)); add(UInt16(1)); add(UInt16(all.count))
  for (size, p) in zip(sizes, all) {
    add(UInt8(size % 256)); add(UInt8(size % 256)); add(UInt16(0)); add(UInt16(1)); add(UInt16(32)); add(UInt32(p.count)); add(UInt32(at))
    at += p.count
  }
  return all.reduce(head, +)
}

// Usage: icon folder [iphone], or icon windows/icon.ico
let dir = CommandLine.arguments[1]
func save(_ data: Data, _ name: String) throws { try data.write(to: URL(fileURLWithPath: dir + name)) }
if dir.hasSuffix(".ico") { try save(ico([16, 20, 24, 32, 40, 48, 64, 128, 256]), ""); exit(0) }
try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
if CommandLine.arguments.last == "iphone" {
  for scale in [2, 3] { try save(png(60 * scale, tile: false, edge: false), "/icon@\(scale)x.png") }
} else {
  for size in [16, 32, 128, 256, 512] { for scale in [1, 2] { try save(png(size * scale), "/icon_\(size)x\(size)\(scale == 2 ? "@2x" : "").png") } }
}
