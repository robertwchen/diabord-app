// Keeps the data in one file on this iPhone, with a copy of every day next to it.
import Foundation

struct Disk {
  let dir: URL
  private var file: URL { dir.appending(path: "diabord.json") }
  private var copies: URL { dir.appending(path: "copies") }

  static var coder: (JSONEncoder, JSONDecoder) {
    let e = JSONEncoder(), d = JSONDecoder()
    e.keyEncodingStrategy = .convertToSnakeCase
    e.dateEncodingStrategy = .iso8601
    d.keyDecodingStrategy = .convertFromSnakeCase
    d.dateDecodingStrategy = .iso8601
    return (e, d)
  }

  /// What was saved, or nil the first time. If the file is damaged or missing, brings back the newest good copy and says so.
  func load() -> (book: Book?, problem: String?) {
    let fm = FileManager.default, read = { (u: URL) in try? Self.coder.1.decode(Book.self, from: Data(contentsOf: u)) }
    try? fm.createDirectory(at: copies, withIntermediateDirectories: true)
    if let b = read(file) { return (b, nil) }
    let there = fm.fileExists(atPath: file.path)
    if there { try? fm.moveItem(at: file, to: dir.appending(path: "damaged-\(Int(Date().timeIntervalSince1970)).json")) }  // Never deleted.
    for c in allCopies().reversed() {
      guard let b = read(c) else { continue }
      try? save(b)
      return (b, "Your data was missing or damaged, so Diabord brought back the copy from \(c.deletingPathExtension().lastPathComponent).")
    }
    return (nil, there ? "Your data was damaged and there was no copy yet. The damaged file is kept on this iPhone." : nil)
  }

  func save(_ b: Book) throws {
    keepCopy(day(.now))
    try Self.coder.0.encode(b).write(to: file, options: .atomic)
  }

  private func allCopies() -> [URL] {
    let all = (try? FileManager.default.contentsOfDirectory(at: copies, includingPropertiesForKeys: nil)) ?? []
    return all.filter { $0.pathExtension == "json" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
  }
  var lastCopy: String? { allCopies().last?.deletingPathExtension().lastPathComponent }

  /// Keeps the data as it is now, before today's first change or before a copy from the Mac comes in. The newest 40 stay.
  func keepCopy(_ name: String) {
    let to = copies.appending(path: name + ".json"), fm = FileManager.default
    guard fm.fileExists(atPath: file.path), !fm.fileExists(atPath: to.path) else { return }
    try? fm.copyItem(at: file, to: to)
    for old in allCopies().dropLast(40) { try? fm.removeItem(at: old) }
  }
}
