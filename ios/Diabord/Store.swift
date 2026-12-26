// Everything Diabord knows on this iPhone, in one file. Videos stay in Photos: only their IDs, dates and sizes are kept here.
// The rules are the same as on the Mac (server/db.js). Needs only Foundation, so ios/test/checks.swift can check it on a Mac.
import Foundation
import Observation

enum Status: String, Codable, CaseIterable {
  case none = "", next, practicing, learned // From not started to done.
  var name: String { switch self { case .none: "Not started"; case .next: "Up next"; case .practicing: "Working on"; case .learned: "Learned" } }
}
enum Kind: String, Codable { case how, me; var name: String { self == .how ? "Taught to me" : "Me" } }
enum Theme: String, Codable, CaseIterable { case auto, light, dark }
let types = ["1D", "2D", "3D", "Vertax"]

struct Trick: Codable, Identifiable, Hashable {
  var id: String, en = "", zh = "", type = "2D", series = "", importance = ""
  var status = Status.none, learnedOn: String?, movedAt = "", place: Double? // place: where it is in Working on or Up next, lowest first.
  var note = "", link = "", own = true, added = false
  var mac: Bool?, changed: Date? // changed: when you last changed it on this iPhone.
}

/// A diabolo video. It has no trick until it is named. sure = false means the finder was not certain.
struct Clip: Codable, Identifiable, Hashable {
  var id: String, photo: String? // photo: its ID in this iPhone's Photos, once found there.
  var day: String, at: Date, seconds: Double, width: Int, height: Int
  var sure = true, hidden = false, trick: String?, kind: Kind?, by = "", note = ""
  var mac: Bool?, changed: Date?
}

struct Settings: Codable, Hashable {
  struct Earlier: Codable, Hashable { var before: String, longest: Double }
  var theme = Theme.auto, longest = 120.0, earlier: Earlier? // earlier: another limit for videos filmed before a day.
}

struct Book: Codable, Equatable {
  var format = 1, tricks: [Trick] = [], videos: [Clip] = [], settings = Settings()
  var gone: [String: Date] = [:] // Tricks deleted on this iPhone, so a copy from the Mac doesn't bring them back.
  var lookFrom: Date?            // Older videos were already looked at on the Mac.
}

/// What `npm run phone` writes on the Mac.
struct MacCopy: Decodable { let diabord: Int, made: Date, tricks: [Trick], videos: [Clip], settings: Settings? }

/// A video in Photos.
struct Found: Hashable, Sendable { let id: String, at: Date, seconds: Double, width: Int, height: Int }

/// What is filled in for one or several videos before it is saved.
struct Draft: Equatable { var trick: String?, en = "", type: String?, by = "", note = "" }

struct Toast: Equatable { let text: String, was: Book? }

func day(_ d: Date) -> String {
  let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: d)
  return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
}
extension String {
  var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
  var words: [String] { lowercased().split(whereSeparator: \.isWhitespace).map(String.init) }
}

@MainActor @Observable final class Store {
  private(set) var book = Book()
  var toast: Toast?
  var problem: String?
  @ObservationIgnored var last = Draft(type: "2D") // The same person usually teaches several in a row.
  @ObservationIgnored let dir: URL
  @ObservationIgnored private var pending: Task<Void, Never>?

  private var file: URL { dir.appending(path: "diabord.json") }
  private var copies: URL { dir.appending(path: "copies") }
  static var coder: (JSONEncoder, JSONDecoder) {
    let e = JSONEncoder(), d = JSONDecoder()
    e.keyEncodingStrategy = .convertToSnakeCase; e.dateEncodingStrategy = .iso8601
    d.keyDecodingStrategy = .convertFromSnakeCase; d.dateDecodingStrategy = .iso8601
    return (e, d)
  }

  /// library: the trick roadmap a new user starts with.
  init(dir: URL, library: Data) {
    self.dir = dir
    let fm = FileManager.default, read = { (u: URL) in try? Self.coder.1.decode(Book.self, from: Data(contentsOf: u)) }
    try? fm.createDirectory(at: copies, withIntermediateDirectories: true)
    if let b = read(file) { book = b; return }
    let there = fm.fileExists(atPath: file.path)
    // Damaged or missing: keeps the damaged file next to it and brings back the newest good copy.
    if there { try? fm.moveItem(at: file, to: dir.appending(path: "damaged-\(Int(Date().timeIntervalSince1970)).json")) }
    for c in allCopies().reversed() { if let b = read(c) { book = b; save(); problem = "Your data was missing or damaged, so Diabord brought back the copy from \(c.deletingPathExtension().lastPathComponent)."; return } }
    if there { problem = "Your data was damaged and there was no copy yet. The damaged file is kept on this iPhone." }
    struct Line: Decodable { let id, en, zh, type, series, importance, link: String }
    book.tricks = ((try? JSONDecoder().decode([Line].self, from: library)) ?? []).map { Trick(id: $0.id, en: $0.en, zh: $0.zh, type: $0.type, series: $0.series, importance: $0.importance, link: $0.link, own: false) }
  }

  // MARK: Saving

  private func allCopies() -> [URL] {
    ((try? FileManager.default.contentsOfDirectory(at: copies, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "json" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
  }
  var lastCopy: String? { allCopies().last?.deletingPathExtension().lastPathComponent }

  /// Keeps the data as it is now, before today's first change or before a copy from the Mac comes in. The newest 40 stay.
  private func keepCopy(_ name: String) {
    let to = copies.appending(path: name + ".json"), fm = FileManager.default
    guard fm.fileExists(atPath: file.path), !fm.fileExists(atPath: to.path) else { return }
    try? fm.copyItem(at: file, to: to)
    for old in allCopies().dropLast(40) { try? fm.removeItem(at: old) }
  }

  func save() {
    pending?.cancel(); pending = nil
    keepCopy(day(.now))
    do { try Self.coder.0.encode(book).write(to: file, options: .atomic); if problem?.hasPrefix("Not saved") == true { problem = nil } } catch { problem = "Not saved: \(error.localizedDescription)" }
  }
  /// For typing: saves shortly after it stops.
  private func saveSoon() {
    pending?.cancel()
    pending = Task { try? await Task.sleep(for: .milliseconds(500)); if !Task.isCancelled { save() } }
  }
  func finish() { if pending != nil { save() } }

  /// Makes one change, saves it and says what happened. Undo puts everything back as it was.
  func change(_ say: String? = nil, typing: Bool = false, _ edit: (inout Book) -> Void) {
    let was = book
    var b = book
    edit(&b)
    guard b != was else { return }
    let tricks = Dictionary(uniqueKeysWithValues: was.tricks.map { ($0.id, $0) }), videos = Dictionary(uniqueKeysWithValues: was.videos.map { ($0.id, $0) }), now = Date(timeIntervalSince1970: Date().timeIntervalSince1970.rounded(.down))
    for i in b.tricks.indices where tricks[b.tricks[i].id] != b.tricks[i] { b.tricks[i].changed = now }
    for i in b.videos.indices where videos[b.videos[i].id] != b.videos[i] { b.videos[i].changed = now }
    let left = Set(b.tricks.map(\.id))
    for t in was.tricks where !left.contains(t.id) { b.gone[t.id] = now }
    for t in left { b.gone[t] = nil }
    book = b
    typing ? saveSoon() : save()
    if let say { toast = Toast(text: say, was: was) }
  }
  func undo() {
    guard let was = toast?.was else { return }
    let old = Set(was.videos.map(\.id))
    change { b in
      b.tricks = was.tricks
      b.videos = was.videos + b.videos.filter { !old.contains($0.id) } // Found in the meantime.
    }
    toast = nil
  }

  // MARK: Looking things up

  func trick(_ id: String?) -> Trick? { id.flatMap { id in book.tricks.first { $0.id == id } } }
  func video(_ id: String) -> Clip? { book.videos.first { $0.id == id } }
  func list(_ s: Status) -> [Trick] { book.tricks.filter { $0.status == s }.sorted { ($0.place ?? 0) < ($1.place ?? 0) } }
  /// Its videos, newest first.
  func clips(_ t: Trick, _ kind: Kind? = nil) -> [Clip] { book.videos.filter { $0.trick == t.id && !$0.hidden && (kind == nil || $0.kind == kind) }.sorted { $0.at > $1.at } }
  func name(_ t: Trick) -> String {
    if !t.en.isEmpty || !t.zh.isEmpty { return t.en.isEmpty ? t.zh : t.en }
    return clips(t).first { !$0.by.isEmpty }.map { "\($0.by)’s trick" } ?? "No name yet"
  }
  /// Tricks that are only the name of a video of yourself are left out of Tricks, as on the Mac.
  func listed(_ t: Trick) -> Bool { !t.own || t.added || t.status != .none || !t.note.isEmpty || !t.link.isEmpty || !clips(t, .how).isEmpty }
  /// An existing trick with exactly this name. A Chinese name counts only when one trick has it.
  func named(_ s: String, in b: Book? = nil) -> Trick? {
    let s = s.trimmed.lowercased(), all = (b ?? book).tricks
    guard !s.isEmpty else { return nil }
    let zh = all.filter { $0.zh.lowercased() == s }
    return all.first { $0.en.lowercased() == s } ?? (zh.count == 1 ? zh[0] : nil)
  }
  func known(_ d: Draft) -> Trick? { trick(d.trick) ?? named(d.en) }
  func type(_ d: Draft) -> String { d.type ?? known(d)?.type ?? last.type ?? "2D" }

  func suggestions(_ typed: String, except: String? = nil) -> [Trick] {
    let w = typed.words
    guard let first = w.first else { return [] }
    let rank = { (t: Trick) in (t.en.lowercased().hasPrefix(first) ? 0 : 1) + (t.status == .none ? 2 : 0) }
    return Array(book.tricks.filter { t in t.id != except && !(t.en + t.zh).isEmpty && w.allSatisfy { "\(t.en) \(t.zh)".lowercased().contains($0) } }.sorted { rank($0) < rank($1) }.prefix(5))
  }
  /// People named before that fit what is typed, most used first. The same name in other capitals counts as one.
  func people(_ typed: String) -> [String] {
    let said = typed.trimmed.lowercased(), all = Dictionary(grouping: book.videos.map(\.by.trimmed).filter { !$0.isEmpty }) { $0.lowercased() }
    let hits = all.filter { $0.key != said && (said.isEmpty || $0.key.contains(said)) }
    return hits.sorted { a, b in
      let x = a.key.hasPrefix(said), y = b.key.hasPrefix(said)
      return x != y ? x : a.value.count != b.value.count ? a.value.count > b.value.count : a.key < b.key
    }.prefix(6).map { n in n.value.first { $0 != n.key } ?? n.value[0] }
  }

  enum Filter: Hashable { case all, name, how, me, maybe }
  var shown: [Clip] { book.videos.filter { !$0.hidden } }
  func videos(_ f: Filter, _ search: String = "") -> [Clip] {
    let w = search.replacingOccurrences(of: ",", with: " ").words
    return shown.filter { v in
      if (f == .maybe) == v.sure { return false }
      if f == .name && v.trick != nil || f == .how && v.kind != .how || f == .me && v.kind != .me { return false }
      if w.isEmpty { return true }
      let t = trick(v.trick), when = v.at.formatted(.dateTime.weekday(.wide).month(.wide).day().year()) + " " + v.at.formatted(.dateTime.month(.abbreviated).day())
      let text = [t.map { "\(name($0)) \($0.zh) \($0.type) \($0.note)" } ?? "no name yet", v.by, v.note, v.kind?.name ?? "", when].joined(separator: " ").replacingOccurrences(of: ",", with: "").lowercased()
      // A lone number is a day or a year, so "Oct 2" doesn't find Oct 20, or every 2D trick in October.
      return w.allSatisfy { x in x.count < 3 && Int(x) != nil ? text.split { !$0.isLetter && !$0.isNumber }.contains { $0 == x } : text.contains(x) }
    }.sorted { $0.at > $1.at }
  }
  func tricks(_ search: String, type: String?) -> [Trick] {
    let w = search.words
    return book.tricks.filter { t in
      guard listed(t), type == nil || t.type == type else { return false }
      if w.isEmpty { return t.status != .learned } // Learned tricks have their own screen, but search finds them.
      let text = ([name(t), t.zh, t.note, t.series, t.type] + clips(t).flatMap { [$0.by, $0.note] }).joined(separator: " ").lowercased()
      return w.allSatisfy(text.contains)
    }
  }

  // MARK: Tricks

  private static func set(_ id: String, _ s: Status, _ b: inout Book) {
    guard let i = b.tricks.firstIndex(where: { $0.id == id }), b.tricks[i].status != s else { return }
    let places = b.tricks.filter { $0.status == s }.compactMap(\.place)
    b.tricks[i].status = s
    b.tricks[i].learnedOn = s == .learned ? day(.now) : nil
    b.tricks[i].movedAt = Date().ISO8601Format()
    // New ones go on top of Working on, or to the end of Up next.
    b.tricks[i].place = s == .practicing ? (places.min() ?? 2) - 1 : s == .next ? (places.max() ?? 0) + 1 : nil
  }
  func move(_ id: String, to s: Status) {
    guard let t = trick(id), t.status != s else { return }
    let says = s != .none ? s.name : t.status == .next ? "Taken off Up next" : "Not working on"
    change("\(says): \(name(t))") { Self.set(id, s, &$0) }
  }
  /// Puts both lists in this order, after a trick was dragged.
  func arrange(practicing: [String], next: [String]) {
    let crossed = practicing.contains { trick($0)?.status != .practicing } || next.contains { trick($0)?.status != .next }
    let who = (practicing + next).compactMap(trick).first { ($0.status == .practicing) != practicing.contains($0.id) }
    change(crossed ? who.map { "\($0.status == .next ? "Working on" : "Up next"): \(name($0))" } : nil) { b in
      for (s, ids) in [(Status.practicing, practicing), (.next, next)] {
        for (n, id) in ids.enumerated() { Self.set(id, s, &b); if let i = b.tricks.firstIndex(where: { $0.id == id }) { b.tricks[i].place = Double(n + 1) } }
      }
    }
  }
  /// Adds what is typed in an "Add a trick" box: a name, a YouTube link, or both. Returns what is wrong with it, or nil.
  func add(_ said: String, trick id: String? = nil, to s: Status) -> String? {
    let link = said.split(whereSeparator: \.isWhitespace).map(String.init).first { $0.hasPrefix("https://") || $0.hasPrefix("http://") } ?? ""
    let en = said.replacingOccurrences(of: link, with: "").trimmed
    if id == nil && en.isEmpty { return link.isEmpty ? "Type a name first." : "Type a name in front of the link." }
    if let t = trick(id) ?? named(en), t.status == s, s != .none { toast = Toast(text: "Already in \(s.name): \(name(t))", was: nil); return nil }
    let old = trick(id) ?? named(en), title = old.map(name) ?? en
    change("\(s == .none ? "Added" : s.name): \(title)") { b in
      let to = old?.id ?? "p-" + UUID().uuidString
      if old == nil { b.tricks.append(Trick(id: to, en: en, type: Self.guess(en) ?? last.type ?? "2D")) }
      guard let i = b.tricks.firstIndex(where: { $0.id == to }) else { return }
      b.tricks[i].added = true
      if b.tricks[i].link.isEmpty { b.tricks[i].link = link }
      if s != .none { Self.set(to, s, &b) }
    }
    return nil
  }
  static func guess(_ s: String) -> String? {
    let s = s.lowercased()
    for (t, marks) in [("Vertax", ["vertax", "直立"]), ("3D", ["3d", "三鈴"]), ("2D", ["2d", "雙鈴", "2 diabolo"]), ("1D", ["1d", "單鈴"])] where marks.contains(where: s.contains) { return t }
    return nil
  }
  func edit(_ id: String, typing: Bool = false, _ f: (inout Trick) -> Void) {
    change(typing: typing) { b in if let i = b.tricks.firstIndex(where: { $0.id == id }) { f(&b.tricks[i]) } }
  }
  func merge(_ id: String, into: String) {
    guard let from = trick(id), let to = trick(into), id != into else { return }
    change("Merged into \(name(to))") { b in
      for i in b.videos.indices where b.videos[i].trick == id { b.videos[i].trick = into }
      guard let i = b.tricks.firstIndex(where: { $0.id == into }) else { return }
      Self.join(from, into: &b.tricks[i])
      b.tricks.removeAll { $0.id == id }
    }
  }
  private static func join(_ from: Trick, into t: inout Trick) {
    let order = Status.allCases
    if order.firstIndex(of: from.status)! > order.firstIndex(of: t.status)! { t.status = from.status; t.learnedOn = from.learnedOn; t.movedAt = from.movedAt; t.place = from.place }
    if t.zh.isEmpty { t.zh = from.zh }
    if t.link.isEmpty { t.link = from.link }
    t.note = [t.note, from.note].filter { !$0.isEmpty }.joined(separator: "\n")
    t.added = t.added || from.added
  }
  func delete(_ id: String) {
    guard let t = trick(id), clips(t).isEmpty else { return }
    change("Deleted \(name(t))") { b in
      for i in b.videos.indices where b.videos[i].trick == id { b.videos[i].trick = nil; b.videos[i].kind = nil } // Only ones that were taken out.
      b.tricks.removeAll { $0.id == id }
    }
  }

  // MARK: Videos

  func draft(_ v: Clip) -> Draft {
    guard let t = trick(v.trick) else { return Draft() }
    return Draft(trick: t.id, en: name(t), by: v.by, note: v.note)
  }
  /// Names one or several videos: which trick, who is in it, who taught it, a comment.
  func name(_ ids: [String], _ d: Draft, _ kind: Kind) {
    let old = known(d), en = d.en.trimmed, type = type(d), by = d.by.trimmed, id = old?.id ?? "p-" + UUID().uuidString, many = ids.count > 1
    let title = old.map(name) ?? (en.isEmpty ? "a trick with no name yet" : en)
    change("Saved \(many ? "\(ids.count) videos " : "")to \(old == nil && kind == .how && !en.isEmpty ? "a new trick, " : "")\(title)") { b in
      if old == nil { b.tricks.append(Trick(id: id, en: en, type: type)) }
      if let i = b.tricks.firstIndex(where: { $0.id == id }) { b.tricks[i].type = type }
      for i in b.videos.indices where ids.contains(b.videos[i].id) {
        b.videos[i].trick = id; b.videos[i].kind = kind; b.videos[i].sure = true; b.videos[i].hidden = false
        if !many || !by.isEmpty { b.videos[i].by = by } // For several, an empty box leaves each one as it is.
        if !many { b.videos[i].note = d.note.trimmed }
      }
    }
    last = Draft(trick: id, type: old == nil ? type : last.type, by: by)
  }
  func clear(_ ids: [String]) {
    change("Moved back to “To name”") { b in for i in b.videos.indices where ids.contains(b.videos[i].id) { b.videos[i].trick = nil; b.videos[i].kind = nil; b.videos[i].by = ""; b.videos[i].note = "" } }
  }
  func hide(_ ids: [String], _ hidden: Bool = true) {
    change(hidden ? "\(ids.count == 1 ? "Taken" : "\(ids.count) videos taken") out of Diabord. Still in Photos." : "Back in Videos") { b in
      for i in b.videos.indices where ids.contains(b.videos[i].id) { b.videos[i].hidden = hidden; if !hidden { b.videos[i].sure = true } }
    }
  }
  func settings(_ f: (inout Settings) -> Void) { change { f(&$0.settings) } }

  /// Adds videos from Photos that are not here yet. Returns how many. Not marked as your change, so a name from the Mac still wins.
  @discardableResult func add(_ list: [(Found, sure: Bool)]) -> Int {
    let here = Set(book.videos.compactMap(\.photo))
    let new = list.filter { !here.contains($0.0.id) }.map { v, sure in Clip(id: v.id, photo: v.id, day: day(v.at), at: v.at, seconds: v.seconds, width: v.width, height: v.height, sure: sure) }
    guard !new.isEmpty else { return 0 }
    book.videos += new
    save()
    return new.count
  }
  /// A video you picked yourself. Returns its ID here.
  func pick(_ v: Found) -> String {
    add([(v, sure: true)])
    let id = book.videos.first { $0.photo == v.id }!.id
    if let c = video(id), c.hidden || !c.sure { hide([id], false) }
    return id
  }
  /// Whether to look at a new video: not too long, and not already looked at on the Mac.
  func wants(_ v: Found) -> Bool {
    let s = book.settings, limit = s.earlier.map { day(v.at) < $0.before ? max(s.longest, $0.longest) : s.longest } ?? s.longest
    return v.seconds >= 1.5 && v.seconds <= limit && v.at >= book.lookFrom ?? .distantPast
  }

  // MARK: From the Mac

  /// Whether two are the same video. Photos gives it another ID on every device, but the time, size and length stay the same.
  private static func same(_ a: (at: Date, seconds: Double, width: Int, height: Int), _ b: (at: Date, seconds: Double, width: Int, height: Int)) -> Bool {
    abs(a.at.timeIntervalSince(b.at)) < 1.5 && a.width == b.width && a.height == b.height && abs(a.seconds - b.seconds) < 0.2
  }

  /// Brings in the tricks and names from the Mac. What you changed on this iPhone after the copy was made stays.
  func bringIn(_ copy: MacCopy) {
    save(); keepCopy("\(day(.now)) before the Mac copy at \(Int(Date().timeIntervalSince1970))")
    var b = book
    let newer = { (d: Date?) in (d ?? .distantPast) > copy.made }

    // Tricks. One made on this iPhone with the same name becomes the Mac's.
    var here = Dictionary(uniqueKeysWithValues: b.tricks.map { ($0.id, $0) }), renamed: [String: String] = [:], tricks: [Trick] = []
    for var t in copy.tricks where !newer(b.gone[t.id]) {
      if let mine = here.removeValue(forKey: t.id), newer(mine.changed) { t = mine; t.mac = true }
      tricks.append(t)
    }
    let first = copy.tricks.isEmpty ? nil : Book(tricks: tricks)
    for mine in b.tricks where here[mine.id] != nil && mine.own && mine.mac != true { // The rest was deleted on the Mac.
      if let first, let t = named(mine.en, in: first), let i = tricks.firstIndex(where: { $0.id == t.id }) { renamed[mine.id] = t.id; Self.join(mine, into: &tricks[i]) } else { tricks.append(mine) }
    }

    // Videos.
    var mine = b.videos, videos: [Clip] = []
    for var v in copy.videos {
      if let i = mine.firstIndex(where: { $0.id == v.id }) ?? mine.firstIndex(where: { $0.mac != true && Self.same(($0.at, $0.seconds, $0.width, $0.height), (v.at, v.seconds, v.width, v.height)) }) {
        var m = mine.remove(at: i)
        if newer(m.changed) { m.id = v.id; m.mac = true; v = m } else { v.photo = m.photo }
      }
      videos.append(v)
    }
    videos += mine
    let left = Set(tricks.map(\.id))
    for i in videos.indices {
      if let t = videos[i].trick, let to = renamed[t] { videos[i].trick = to }
      if let t = videos[i].trick, !left.contains(t) { videos[i].trick = nil; videos[i].kind = nil }
    }
    b.tricks = tricks; b.videos = videos
    if let s = copy.settings { b.settings.longest = s.longest; b.settings.earlier = s.earlier }
    b.lookFrom = copy.made.addingTimeInterval(-3 * 86400) // The last days again: they may not have reached the Mac yet.
    book = b
    save()
  }

  /// Finds the Mac's videos in this iPhone's Photos. Returns how many are there and how many should be.
  @discardableResult func match(_ all: [Found]) -> (here: Int, of: Int) {
    let ids = Set(all.map(\.id)), times = Dictionary(grouping: all) { Int($0.at.timeIntervalSince1970) }
    var used = Set(book.videos.compactMap(\.photo)).intersection(ids), b = book
    for i in b.videos.indices where !(b.videos[i].photo.map(ids.contains) ?? false) {
      let v = b.videos[i], s = Int(v.at.timeIntervalSince1970)
      let hits = (s - 2 ... s + 2).flatMap { times[$0] ?? [] }.filter { !used.contains($0.id) && Self.same(($0.at, $0.seconds, $0.width, $0.height), (v.at, v.seconds, v.width, v.height)) }
      let best = hits.min { abs($0.seconds - v.seconds) + abs($0.at.timeIntervalSince(v.at)) < abs($1.seconds - v.seconds) + abs($1.at.timeIntervalSince(v.at)) }
      b.videos[i].photo = best?.id
      if let best { used.insert(best.id) }
    }
    if b != book { book = b; save() }
    return (shown.filter { $0.photo != nil }.count, shown.count)
  }
}
