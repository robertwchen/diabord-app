// A small WebKit window (the engine the Mac app uses) driven line by line by run.mjs. Also makes the sample video.
import AVFoundation
import WebKit

setvbuf(stdout, nil, _IOLBF, 0)
if CommandLine.arguments.count > 2, CommandLine.arguments[1] == "sample" {
  let out = URL(fileURLWithPath: CommandLine.arguments[2])
  let w = try! AVAssetWriter(outputURL: out, fileType: .mp4)
  let i = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 180, AVVideoHeightKey: 320])
  let a = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: i, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: 180, kCVPixelBufferHeightKey as String: 320])
  w.add(i); w.startWriting(); w.startSession(atSourceTime: .zero)
  for n in 0..<150 {
    while !i.isReadyForMoreMediaData { usleep(1000) }
    var b: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, a.pixelBufferPool!, &b)
    CVPixelBufferLockBaseAddress(b!, []); memset(CVPixelBufferGetBaseAddress(b!)!, Int32(60 + n), CVPixelBufferGetDataSize(b!)); CVPixelBufferUnlockBaseAddress(b!, [])
    a.append(b!, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: 30))
  }
  i.markAsFinished()
  let s = DispatchSemaphore(value: 0); w.finishWriting { s.signal() }; s.wait()
  exit(w.status == .completed ? 0 : 1)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let config = WKWebViewConfiguration()
config.mediaTypesRequiringUserActionForPlayback = []
config.websiteDataStore = .nonPersistent()
let frame = NSRect(x: 0, y: 0, width: 1160, height: 820)
let window = NSWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
let web = WKWebView(frame: frame, configuration: config)
window.contentView = web; window.alphaValue = 0.01; window.ignoresMouseEvents = true; window.orderBack(nil)

/// WebKit asks macOS which mouse buttons are down right now. In a test that has to be the pretend mouse, not yours.
var held = 0
let ask: @convention(block) (AnyObject) -> Int = { _ in held }
method_setImplementation(class_getClassMethod(NSEvent.self, #selector(getter: NSEvent.pressedMouseButtons))!, imp_implementationWithBlock(ask))

func say(_ o: [String: Any]) { print(String(decoding: try! JSONSerialization.data(withJSONObject: o, options: .fragmentsAllowed), as: UTF8.self)) }
/// Each line is {"js": …}, {"url": …}, {"width": points}, {"keys": text} or {"shot": file}. Each gets one line back.
Thread.detachNewThread {
  while let line = readLine() {
    let o = try! JSONSerialization.jsonObject(with: Data(line.utf8)) as! [String: String]
    DispatchQueue.main.async {
      if let u = o["url"] { web.load(URLRequest(url: URL(string: u)!)); say(["ok": true]) }
      if let js = o["js"] {
        web.callAsyncJavaScript(js, in: nil, in: .page) { r in
          switch r {
          case .success(let v): say(["value": v as? String ?? "null"])
          case .failure(let e): say(["error": (e as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? e.localizedDescription])
          }
        }
      }
      if let s = o["width"], let w = Double(s) {
        window.setContentSize(NSSize(width: w, height: 820)); say(["ok": true])
      }
      // The mouse itself, so what WebKit does on its own (clicks, dragging pictures) is part of the test.
      if let m = o["mouse"], let x = Double(o["x"]!), let y = Double(o["y"]!) {
        let type: NSEvent.EventType = m == "down" ? .leftMouseDown : m == "up" ? .leftMouseUp : .leftMouseDragged
        let e = NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: web.frame.height - y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: m == "up" ? 0 : 1)!
        held = m == "up" ? 0 : 1
        if m == "down" { web.mouseDown(with: e) } else if m == "up" { web.mouseUp(with: e) } else { web.mouseDragged(with: e) }
        say(["ok": true])
      }
      // Real keys, one after another, for boxes that WebKit draws itself, like the date.
      if let keys = o["keys"] {
        window.makeFirstResponder(web)
        for k in keys {
          let code: UInt16 = k == "\r" ? 36 : k == "\t" ? 48 : [29, 18, 19, 20, 21, 23, 22, 26, 28, 25][Int(String(k)) ?? 0]
          for t in [NSEvent.EventType.keyDown, .keyUp] {
            let e = NSEvent.keyEvent(with: t, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, characters: String(k), charactersIgnoringModifiers: String(k), isARepeat: false, keyCode: code)!
            if t == .keyDown { web.keyDown(with: e) } else { web.keyUp(with: e) }
          }
        }
        say(["ok": true])
      }
      if let f = o["shot"] {
        web.takeSnapshot(with: nil) { i, _ in
          if let t = i?.tiffRepresentation, let p = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: f)) }
          say(["ok": true])
        }
      }
    }
  }
  exit(0)
}
app.run()
