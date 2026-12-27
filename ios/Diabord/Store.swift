// The one place that changes data. Screens read from store.book and ask the store for changes: it makes one, saves it, says so,
// and can undo it.
// What a change does is in Rules.swift, where it is kept in Disk.swift. Needs no screens, so ios/test/checks.swift can check it on a Mac.
import Foundation
import Observation

struct Toast: Equatable { let text: String, was: Book? }

@MainActor @Observable final class Store {
  private(set) var book = Book()
  var toast: Toast?
  var problem: String?
  @ObservationIgnored var last = Draft(type: "2D")  // The same person usually teaches several in a row.
  @ObservationIgnored let disk: Disk
  @ObservationIgnored private var pending: Task<Void, Never>?

  /// library: the trick roadmap a new user starts with.
  init(dir: URL, library: Data) {
    disk = Disk(dir: dir)
    let saved = disk.load()
    problem = saved.problem
    if let b = saved.book { book = b } else { book.tricks = Self.roadmap(library) }
  }
  private static func roadmap(_ library: Data) -> [Trick] {
    struct Line: Decodable { let id, en, zh, type, series, importance, link: String }
    let lines = (try? JSONDecoder().decode([Line].self, from: library)) ?? []
    return lines.map {
      Trick(id: $0.id, en: $0.en, zh: $0.zh, type: $0.type, series: $0.series, importance: $0.importance, link: $0.link, own: false)
    }
  }

  // MARK: Saving

  func save() {
    pending?.cancel()
    pending = nil
    do {
      try disk.save(book)
      if problem?.hasPrefix("Not saved") == true { problem = nil }
    } catch { problem = "Not saved: \(error.localizedDescription)" }
  }
  /// For typing: saves shortly after it stops.
  private func saveSoon() {
    pending?.cancel()
    pending = Task {
      try? await Task.sleep(for: .milliseconds(500))
      if !Task.isCancelled { save() }
    }
  }
  func finish() { if pending != nil { save() } }

  /// Makes one change, saves it and says what happened. Undo puts everything back as it was.
  private func change(_ say: String? = nil, typing: Bool = false, _ edit: (inout Book) -> Void) {
    let was = book
    var b = book
    edit(&b)
    guard b != was else { return }
    b.mark(since: was)
    book = b
    typing ? saveSoon() : save()
    if let say { toast = Toast(text: say, was: was) }
  }
  func undo() {
    guard let was = toast?.was else { return }
    let old = Set(was.videos.map(\.id))
    change { b in
      b.tricks = was.tricks
      b.videos = was.videos + b.videos.filter { !old.contains($0.id) }  // Found in the meantime.
    }
    toast = nil
  }

  // MARK: Tricks

  func move(_ id: String, to s: Status) {
    guard let t = book.trick(id), t.status != s else { return }
    let says = s != .none ? s.name : t.status == .next ? "Taken off Up next" : "Not working on"
    change("\(says): \(book.name(t))") { $0.move(id, to: s) }
  }

  /// Puts both lists in this order, after a trick was dragged.
  func arrange(practicing: [String], next: [String]) {
    let crossed = { (ids: [String], s: Status) in
      ids.compactMap(self.book.trick).first { $0.status != s }.map { "\(s.name): \(self.book.name($0))" }
    }
    change(crossed(practicing, .practicing) ?? crossed(next, .next)) { $0.arrange(practicing: practicing, next: next) }
  }

  /// Adds what is typed in an "Add a trick" box: a name, a link, or both. Returns what is wrong with it, or nil.
  func add(_ said: String, trick id: String? = nil, to s: Status) -> String? {
    let (en, link) = said.nameAndLink, old = book.trick(id) ?? (en.isEmpty ? book.linked(link) : book.named(en))
    if old == nil && en.isEmpty { return link.isEmpty ? "Type a name first." : "Type a name in front of the link." }
    let title = old.map(book.name) ?? en, there = s != .none && old?.status == s
    change("\(s == .none ? "Added" : s.name): \(title)") { b in
      let to = old?.id ?? Trick.newID()
      if old == nil { b.tricks.append(Trick(id: to, en: en, type: en.guessedType ?? last.type ?? "2D")) }
      b.edit(to) {
        $0.added = true
        if $0.link.isEmpty { $0.link = link }
      }
      if s != .none { b.move(to, to: s) }
    }
    if there { toast = Toast(text: "Already in \(s.name): \(title)", was: nil) }
    return nil
  }

  func edit(_ id: String, typing: Bool = false, _ f: (inout Trick) -> Void) { change(typing: typing) { $0.edit(id, f) } }

  func merge(_ id: String, into: String) {
    guard let to = book.trick(into) else { return }
    change("Merged into \(book.name(to))") { $0.merge(id, into: into) }
  }

  func delete(_ id: String) {
    guard let t = book.trick(id), book.clips(t).isEmpty else { return }
    change("Deleted \(book.name(t))") { $0.delete(id) }
  }

  // MARK: Videos

  /// The type to show for what is filled in: your choice, else the trick's own, else the last one used.
  func type(_ d: Draft) -> String { d.type ?? book.known(d)?.type ?? last.type ?? "2D" }

  /// Names one or several videos: which trick, who is in it, who taught it, a comment.
  func name(_ ids: [String], _ d: Draft, _ kind: Kind) {
    let old = book.known(d), en = d.en.trimmed, type = type(d), id = old?.id ?? Trick.newID()
    let title = old.map(book.name) ?? (en.isEmpty ? "a trick with no name yet" : en)
    let to = old != nil ? "to" : kind == .me ? "as" : en.isEmpty ? "to" : "to a new trick,"
    change("Saved \(ids.count > 1 ? "\(ids.count) videos " : "")\(to) \(title)") { b in
      if old == nil { b.tricks.append(Trick(id: id, en: en)) }
      b.edit(id) { $0.type = type }
      b.name(Set(ids), d, kind, trick: id)
    }
    last = Draft(trick: id, type: old == nil ? type : last.type, by: d.by.trimmed)
  }

  func clear(_ ids: [String]) { change("Moved back to “To name”") { $0.clear(Set(ids)) } }

  func hide(_ ids: [String], _ hidden: Bool = true) {
    let out = ids.count == 1 ? "Taken" : "\(ids.count) videos taken"
    change(hidden ? "\(out) out of Diabord. Still in Photos." : "Back in Videos") { $0.hide(Set(ids), hidden) }
  }

  func settings(_ f: (inout Settings) -> Void) { change { f(&$0.settings) } }

  // MARK: From Photos and from the Mac

  /// Adds videos from Photos that are not here yet. Returns how many. Not marked as your change, so a name from the Mac still wins.
  @discardableResult func add(_ list: [(Found, sure: Bool)]) -> Int {
    let here = Set(book.videos.compactMap(\.photo)), new = list.filter { !here.contains($0.0.id) }
    guard !new.isEmpty else { return 0 }
    book.videos += new.map { v, sure in
      Clip(id: v.id, photo: v.id, day: day(v.at), at: v.at, seconds: v.seconds, width: v.width, height: v.height, sure: sure)
    }
    save()
    return new.count
  }

  /// A video you picked yourself. Returns its ID here.
  func pick(_ v: Found) -> String {
    add([(v, sure: true)])
    let c = book.videos.first { $0.photo == v.id }!
    if c.hidden || !c.sure { hide([c.id], false) }
    return c.id
  }

  func bringIn(_ copy: MacCopy) {
    save()
    disk.keepCopy("\(day(.now)) before the Mac copy at \(Int(Date().timeIntervalSince1970))")
    book.bringIn(copy)
    save()
  }

  /// Finds the Mac's videos in this iPhone's Photos. Returns how many are there and how many should be.
  @discardableResult func match(_ all: [Found]) -> (here: Int, of: Int) {
    var b = book
    b.match(all)
    if b != book {
      book = b
      save()
    }
    return (book.shown.count { $0.photo != nil }, book.shown.count)
  }
}

extension Book {
  /// Writes down when you changed what, so that newer changes win when a copy from the Mac comes in.
  fileprivate mutating func mark(since was: Book) {
    let now = Date(timeIntervalSince1970: Date().timeIntervalSince1970.rounded(.down))  // Whole seconds, as in the file.
    let oldTricks = Dictionary(uniqueKeysWithValues: was.tricks.map { ($0.id, $0) }),
      oldVideos = Dictionary(uniqueKeysWithValues: was.videos.map { ($0.id, $0) })
    for i in tricks.indices where oldTricks[tricks[i].id] != tricks[i] { tricks[i].changed = now }
    for i in videos.indices where oldVideos[videos[i].id] != videos[i] { videos[i].changed = now }
    let left = Set(tricks.map(\.id))
    for t in was.tricks where !left.contains(t.id) { gone[t.id] = now }
    for t in left { gone[t] = nil }
  }
}
