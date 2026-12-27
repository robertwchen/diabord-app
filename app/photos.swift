// Reads Apple Photos for Diabord's own server.
// Its only change to Photos is adding a video to the album below. It never deletes, edits or removes anything.
// Listens on 127.0.0.1 only, and every request needs the token, which only that server is given.
import AppKit
import AVFoundation
import Network
import Photos

/// 64 characters nobody can guess.
func secret() -> String { (0..<32).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined() }
let token = secret()

// MARK: Photos

func dayFormatter() -> DateFormatter {
  let f = DateFormatter()
  f.locale = Locale(identifier: "en_US_POSIX")
  f.dateFormat = "yyyy-MM-dd"
  f.isLenient = false
  return f
}

/// Photos can swap its library while Diabord is open, after a repair for example. What Diabord knows of it is then out of date until it is opened again.
var swapped = false
func notice(_ e: Any?) {
  guard let e = e as? NSError else { return }
  if e.domain == "com.apple.photos.error", e.code == 41004 { swapped = true } // "Could not resolve object ID"
  e.underlyingErrors.forEach(notice)
}

func authName() -> String {
  let name = permission()
  return ["authorized", "limited"].contains(name) && (swapped || PHPhotoLibrary.shared().unavailabilityReason != nil) ? "unavailable" : name
}
func permission() -> String {
  switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
  case .authorized: return "authorized"
  case .limited: return "limited"
  case .denied: return "denied"
  case .restricted: return "restricted"
  default: return "undetermined"
  }
}

func videos(from start: Date?, to end: Date?, newestFirst: Bool = false, limit: Int = 0) -> [PHAsset] {
  let o = PHFetchOptions()
  if let start, let end {
    o.predicate = NSPredicate(format: "creationDate >= %@ AND creationDate < %@", start as NSDate, end as NSDate)
  }
  o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: !newestFirst)]
  o.fetchLimit = limit
  var out: [PHAsset] = []
  PHAsset.fetchAssets(with: .video, options: o).enumerateObjects { a, _, _ in out.append(a) }
  return out
}

func asset(_ id: String?) -> PHAsset? {
  guard let id, let a = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject,
        a.mediaType == .video else { return nil }
  return a
}

let dayName = dayFormatter(), moment = ISO8601DateFormatter() // Made once: a library can have thousands of videos.
func describe(_ a: PHAsset) -> [String: Any] {
  let at = a.creationDate ?? .distantPast
  return ["id": a.localIdentifier, "day": dayName.string(from: at), "created": moment.string(from: at),
          "seconds": a.duration, "width": a.pixelWidth, "height": a.pixelHeight]
}

/// Finds the video's file, downloading it from iCloud into Photos' own storage if needed.
func fileURL(_ a: PHAsset, original: Bool = false, _ done: @escaping (URL?, String) -> Void) {
  let o = PHVideoRequestOptions()
  o.isNetworkAccessAllowed = true
  o.deliveryMode = .automatic
  o.version = original ? .original : .current
  PHImageManager.default().requestAVAsset(forVideo: a, options: o) { av, _, info in
    if let u = (av as? AVURLAsset)?.url { return done(u, "") }
    // Slow-motion and edited clips have no single file, so fall back to the original.
    if !original { return fileURL(a, original: true, done) }
    notice(info?[PHImageErrorKey])
    done(nil, (info?[PHImageErrorKey] as? Error)?.localizedDescription ?? "no video file")
  }
}

func thumbnail(_ a: PHAsset, side: Int, _ done: @escaping (Data?) -> Void) {
  let o = PHImageRequestOptions()
  o.isNetworkAccessAllowed = true
  o.deliveryMode = .highQualityFormat
  o.resizeMode = .fast
  PHImageManager.default().requestImage(for: a, targetSize: CGSize(width: side, height: side),
                                        contentMode: .aspectFit, options: o) { img, info in
    notice(info?[PHImageErrorKey])
    guard let t = img?.tiffRepresentation, let r = NSBitmapImageRep(data: t) else { return done(nil) }
    done(r.representation(using: .jpeg, properties: [.compressionFactor: 0.8]))
  }
}

/// Opens Photos at the video. Only Photos can do that, so the first time macOS asks whether Diabord may tell it to.
func showInPhotos(_ a: PHAsset, _ done: @escaping (String?) -> Void) {
  let p = Process(), said = Pipe()
  p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
  p.arguments = ["on run {video}", "tell application \"Photos\"", "activate", "spotlight media item id video", "end tell", "end run"].flatMap { ["-e", $0] } + [a.localIdentifier]
  p.standardError = said
  p.terminationHandler = { p in
    let why = String(decoding: said.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    done(p.terminationStatus == 0 ? nil : why.contains("-1743") ? "macOS doesn’t let Diabord open Photos. Turn it on in System Settings, under Privacy & Security, Automation, Diabord." : "Photos couldn’t show this video.")
  }
  do { try p.run() } catch { done("Photos couldn’t show this video.") }
}

let albumTitle = "Diabolo: practicing"

func practiceAlbum() -> PHAssetCollection? {
  let o = PHFetchOptions()
  o.predicate = NSPredicate(format: "localizedTitle == %@", albumTitle)
  return PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: o).firstObject
}

func albumVideoIDs() -> [String] {
  guard let album = practiceAlbum() else { return [] }
  var out: [String] = []
  PHAsset.fetchAssets(in: album, options: nil).enumerateObjects { a, _, _ in out.append(a.localIdentifier) }
  return out
}

/// Adds the video to the album, creating the album the first time. The video itself is not copied or moved.
func addToAlbum(_ a: PHAsset, _ done: @escaping (String?) -> Void) {
  if albumVideoIDs().contains(a.localIdentifier) { return done(nil) }
  let album = practiceAlbum()
  PHPhotoLibrary.shared().performChanges({
    let r = album.map { PHAssetCollectionChangeRequest(for: $0) }
      ?? PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: albumTitle)
    r?.addAssets([a] as NSArray)
  }) { ok, e in done(ok ? nil : e?.localizedDescription ?? "Photos refused the change") }
}

// MARK: HTTP

final class Client {
  let c: NWConnection
  var buf = Data()
  init(_ c: NWConnection) { self.c = c }

  func start() { c.start(queue: .global(qos: .userInitiated)); read() }

  func read() {
    c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { d, _, end, err in
      if let d { self.buf.append(d) }
      if let r = self.buf.range(of: Data("\r\n\r\n".utf8)) {
        self.handle(String(decoding: self.buf[..<r.lowerBound], as: UTF8.self))
      } else if end || err != nil || self.buf.count > 32768 { self.c.cancel() } else { self.read() }
    }
  }

  func head(_ code: String, _ type: String, _ length: UInt64, _ extra: [String] = []) -> Data {
    let l = ["HTTP/1.1 \(code)", "Content-Type: \(type)", "Content-Length: \(length)", "Connection: close",
             "Cache-Control: private, no-store", "X-Content-Type-Options: nosniff",
             "Cross-Origin-Resource-Policy: same-origin"] + extra
    return Data((l.joined(separator: "\r\n") + "\r\n\r\n").utf8)
  }

  func reply(_ code: String, _ type: String, _ body: Data) {
    c.send(content: head(code, type, UInt64(body.count)) + body, isComplete: true,
           completion: .contentProcessed { _ in self.c.cancel() })
  }
  func json(_ o: Any, _ code: String = "200 OK") {
    reply(code, "application/json", (try? JSONSerialization.data(withJSONObject: o)) ?? Data("{}".utf8))
  }
  func fail(_ code: String, _ why: String) { json(["error": why], code) }

  func handle(_ text: String) {
    let lines = text.components(separatedBy: "\r\n")
    let first = lines[0].split(separator: " ")
    guard first.count == 3, let u = URLComponents(string: String(first[1])),
          first[0] == (["/album/add", "/ask", "/locate"].contains(u.path) ? "POST" : "GET") else {
      return fail("405 Method Not Allowed", "method not allowed")
    }
    var h: [String: String] = [:]
    for l in lines.dropFirst() {
      if let i = l.firstIndex(of: ":") {
        h[l[..<i].lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces)
      }
    }
    // A web page elsewhere cannot send this header or learn the token.
    guard h["host"] == "127.0.0.1:\(port)", h["x-diabord-token"] == token else {
      return fail("403 Forbidden", "not allowed")
    }
    let q = Dictionary((u.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { a, _ in a })
    if u.path == "/ask" { PHPhotoLibrary.requestAuthorization(for: .readWrite) { _ in } } // macOS shows its question. The answer is in /status.
    if ["/status", "/ask"].contains(u.path) { return json(["photos": authName()]) }
    guard ["authorized", "limited"].contains(authName()) else { return fail("409 Conflict", "Photos access is \(authName())") }

    let ids = (q["ids"] ?? "").split(separator: ",").map(String.init)
    switch u.path {
    case "/all": json(["videos": videos(from: nil, to: nil, newestFirst: true).map(describe)])
    // A video's ID here is good on this Mac only. Apple has a second one that is the same on all your devices. What Photos doesn't know is left out.
    case "/shared":
      let known = PHPhotoLibrary.shared().cloudIdentifierMappings(forLocalIdentifiers: ids)
      json(["ids": known.compactMapValues { try? $0.get().stringValue }])
    case "/here":
      let known = PHPhotoLibrary.shared().localIdentifierMappings(for: ids.map(PHCloudIdentifier.init(stringValue:)))
      json(["ids": ids.reduce(into: [String: String]()) { $0[$1] = try? known[PHCloudIdentifier(stringValue: $1)]?.get() }])
    case "/videos":
      let f = dayFormatter()
      var start: Date?
      if q["day"] == "latest" {
        start = videos(from: nil, to: nil, newestFirst: true, limit: 1).first?.creationDate
          .map { Calendar.current.startOfDay(for: $0) }
        if start == nil { return json(["day": NSNull(), "videos": []]) }
      } else { start = f.date(from: q["day"] ?? "") }
      guard let start, let end = Calendar.current.date(byAdding: .day, value: 1, to: start) else {
        return fail("400 Bad Request", "day must be YYYY-MM-DD")
      }
      json(["day": f.string(from: start), "videos": videos(from: start, to: end).map(describe)])
    case "/thumb":
      guard let a = asset(q["id"]) else { return fail("404 Not Found", "no such video") }
      thumbnail(a, side: min(max(Int(q["size"] ?? "") ?? 480, 64), 1600)) { d in
        if let d { self.reply("200 OK", "image/jpeg", d) } else { self.fail("502 Bad Gateway", "no thumbnail") }
      }
    case "/video":
      guard let a = asset(q["id"]) else { return fail("404 Not Found", "no such video") }
      fileURL(a) { url, why in
        if let url { self.stream(url, h["range"]) } else { self.fail("502 Bad Gateway", why) }
      }
    case "/locate":
      guard let a = asset(q["id"]) else { return fail("404 Not Found", "This video isn’t in Photos on this Mac right now.") }
      showInPhotos(a) { why in
        if let why { self.fail("502 Bad Gateway", why) } else { self.json([:]) }
      }
    case "/album":
      json(["exists": practiceAlbum() != nil, "videos": albumVideoIDs()])
    case "/album/add":
      guard let a = asset(q["id"]) else { return fail("404 Not Found", "no such video") }
      addToAlbum(a) { why in
        if let why { self.fail("502 Bad Gateway", why) } else { self.json(["videos": albumVideoIDs()]) }
      }
    default: fail("404 Not Found", "unknown path")
    }
  }

  func stream(_ url: URL, _ range: String?) {
    guard let f = try? FileHandle(forReadingFrom: url), let size = try? f.seekToEnd(), size > 0 else {
      return fail("502 Bad Gateway", "video file could not be opened")
    }
    var lo: UInt64 = 0, hi = size - 1, partial = false
    if let r = range, r.hasPrefix("bytes="), !r.contains(",") {
      let p = r.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false).map { UInt64($0) }
      if p.count == 2 {
        if let a = p[0] { lo = a; hi = min(p[1] ?? hi, hi) } else if let n = p[1] { lo = size - min(n, size) }
        partial = true
      }
      guard lo <= hi else {
        c.send(content: head("416 Range Not Satisfiable", "text/plain", 0, ["Content-Range: bytes */\(size)"]),
               isComplete: true, completion: .contentProcessed { _ in self.c.cancel() })
        return
      }
    }
    let type = url.pathExtension.lowercased() == "mov" ? "video/quicktime" : "video/mp4"
    var extra = ["Accept-Ranges: bytes"]
    if partial { extra.append("Content-Range: bytes \(lo)-\(hi)/\(size)") }
    try? f.seek(toOffset: lo)
    c.send(content: head(partial ? "206 Partial Content" : "200 OK", type, hi - lo + 1, extra),
           completion: .contentProcessed { e in e == nil ? self.pump(f, hi - lo + 1) : self.c.cancel() })
  }

  func pump(_ f: FileHandle, _ left: UInt64) {
    guard left > 0, let d = try? f.read(upToCount: Int(min(left, 262_144))), !d.isEmpty else {
      try? f.close()
      c.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in self.c.cancel() })
      return
    }
    c.send(content: d, completion: .contentProcessed { e in
      if e == nil { self.pump(f, left - UInt64(d.count)) } else { try? f.close(); self.c.cancel() }
    })
  }
}

// MARK: Start

var listener: NWListener?, port = NWEndpoint.Port.any

/// Starts listening on any free port, then says which. If macOS ever stops it, it starts again on the same one.
func startPhotos(_ ready: @escaping (Int) -> Void) {
  let p = NWParameters.tcp
  p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: port)
  p.allowLocalEndpointReuse = true
  let again = { listener?.cancel(); DispatchQueue.main.asyncAfter(deadline: .now() + 1) { startPhotos(ready) } }
  guard let l = try? NWListener(using: p) else { return again() }
  listener = l
  l.newConnectionHandler = { Client($0).start() }
  l.stateUpdateHandler = { s in
    if case .ready = s, port == .any { port = l.port!; ready(Int(port.rawValue)) }
    if case .failed(let e) = s { NSLog("Diabord’s way to Photos stopped: \(e)"); again() }
  }
  l.start(queue: .main)
}
