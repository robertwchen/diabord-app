// Diabord's rules about names, lists and searching: plain functions on the data, without screens or files.
// The Mac has the same ones in public/rules.js and server/db.js. Both must pass every case in test/rules.json.
import Foundation

// MARK: What is typed

extension String {
  var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
  var words: [String] { lowercased().split(whereSeparator: \.isWhitespace).map(String.init) }

  /// The type a name says it is, if it does.
  var guessedType: String? {
    let s = lowercased(), short = s.split { !($0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_")) }
    let says = { (d: String, others: String...) in short.contains { $0 == d || $0 == d + "ia" } || others.contains(where: s.contains) }
    if s.contains("vertax") || s.contains("直立") { return "Vertax" }
    return says("3d", "三鈴") ? "3D" : says("2d", "雙鈴", "2 diabolo") ? "2D" : says("1d", "單鈴") ? "1D" : nil
  }

  /// The YouTube video a link points to.
  var youtube: String? {
    let link = #/^https://(?:(?:www\.|m\.)?youtube\.com/(?:watch\?(?:[^\#]*&)?v=|shorts/)|youtu\.be/)([\w-]{11})(?![\w-])/#
    return firstMatch(of: link).map { String($0.1) }
  }

  /// What is typed in an "Add a trick" box: a name, a link, or both.
  var nameAndLink: (en: String, link: String) {
    guard let link = firstMatch(of: #/https?://\S+/#) else { return (split(whereSeparator: \.isWhitespace).joined(separator: " "), "") }
    let rest = self[..<link.range.lowerBound] + " " + self[link.range.upperBound...]
    return (rest.split(whereSeparator: \.isWhitespace).joined(separator: " "), String(link.0))
  }
}

// MARK: Looking things up

extension Book {
  func trick(_ id: String?) -> Trick? { id.flatMap { id in tricks.first { $0.id == id } } }
  func video(_ id: String) -> Clip? { videos.first { $0.id == id } }

  /// Every trick, the one you moved last first.
  var recent: [Trick] { tricks.sorted { $0.movedAt > $1.movedAt } }
  /// Every video that isn't taken out, newest first.
  var shown: [Clip] { videos.filter { !$0.hidden }.sorted { $0.at > $1.at } }

  /// One of your lists in its own order. Learned has the newest first.
  func list(_ s: Status) -> [Trick] {
    let l = recent.filter { $0.status == s }
    return s == .learned ? l.sorted { ($0.learnedOn ?? "") > ($1.learnedOn ?? "") } : l.sorted { ($0.place ?? 0) < ($1.place ?? 0) }
  }

  /// Its videos, newest first.
  func clips(_ t: Trick, _ kind: Kind? = nil) -> [Clip] {
    videos.filter { $0.trick == t.id && !$0.hidden && (kind == nil || $0.kind == kind) }.sorted { $0.at > $1.at }
  }

  /// Its English name, else its Chinese one, else who taught it.
  func name(_ t: Trick) -> String {
    if !t.en.isEmpty || !t.zh.isEmpty { return t.en.isEmpty ? t.zh : t.en }
    return clips(t).first { !$0.by.isEmpty }.map { "\($0.by)’s trick" } ?? "No name yet"
  }

  /// Whether it belongs in Tricks. One that is only the name of a video of yourself doesn't, until someone teaches it to you,
  /// or you add, link or work on it.
  func listed(_ t: Trick) -> Bool {
    !t.own || t.added || t.status != .none || !t.note.isEmpty || !t.link.isEmpty
      || videos.contains { $0.trick == t.id && $0.kind == .how && !$0.hidden }
  }

  /// The trick with exactly this name, in small or capital letters. A Chinese name counts only when one trick has it.
  func named(_ said: String) -> Trick? {
    let s = said.trimmed.lowercased(), all = recent
    guard !s.isEmpty else { return nil }
    let zh = all.filter { $0.zh.lowercased() == s }
    return all.first { $0.en.lowercased() == s } ?? (zh.count == 1 ? zh[0] : nil)
  }

  /// The trick that has this YouTube video already.
  func linked(_ link: String) -> Trick? { link.youtube.flatMap { id in recent.first { $0.link.youtube == id } } }

  /// The trick a form is about: picked from the list, or typed by name.
  func known(_ d: Draft) -> Trick? { trick(d.trick) ?? named(d.en) }

  /// Tricks that fit what is typed. The ones that start with it and the ones on your lists come first.
  /// except: a trick to leave out. listed: leaves out the ones that are only the name of a video of yourself.
  func suggestions(_ said: String, except: String? = nil, listed only: Bool = false) -> [Trick] {
    let w = said.words
    guard let first = w.first else { return [] }
    let fits = { (t: Trick) in t.id != except && w.allSatisfy("\(t.en) \(t.zh)".lowercased().contains) && (!only || listed(t)) }
    let rank = { (t: Trick) in (t.en.lowercased().hasPrefix(first) ? 0 : 1) + (t.status == .none ? 2 : 0) }
    return recent.filter(fits).sorted { rank($0) < rank($1) }
  }

  /// People named before that fit what is typed, most used first. The same name in other capitals counts as one.
  func people(_ said: String) -> [String] {
    let s = said.trimmed.lowercased(), all = Dictionary(grouping: shown.map(\.by.trimmed).filter { !$0.isEmpty }) { $0.lowercased() }
    let hits = all.filter { $0.key != s && (s.isEmpty || $0.key.contains(s)) }.sorted { a, b in
      let x = a.key.hasPrefix(s), y = b.key.hasPrefix(s)
      return x != y ? x : a.value.count != b.value.count ? a.value.count > b.value.count : a.key < b.key
    }
    return hits.map { name in name.value.first { $0 != name.key } ?? name.value[0] }
  }

  enum Filter: Hashable { case all, name, how, me, maybe }  // name: no name yet. maybe: the finder wasn't sure.

  /// Videos that match the search box and the filter, newest first.
  func videos(_ f: Filter, _ search: String = "") -> [Clip] {
    let about = Dictionary(tricks.map { ($0.id, "\(name($0)) \($0.zh) \($0.type) \($0.note)") }) { a, _ in a }
    let tests = search.replacing(",", with: " ").words.map { x -> (Clip, String) -> Bool in
      if x.prefixMatch(of: #/\d{4}-\d\d/#) != nil { return { v, _ in v.day.hasPrefix(x) } }  // 2026-10 is a month.
      // A lone number is a day, so "Oct 2" doesn't find Oct 20, or every 2D trick in October.
      if x.wholeMatch(of: #/\d{1,2}/#) != nil { return { _, text in text.split { !$0.isLetter && !$0.isNumber }.contains { $0 == x } } }
      return { _, text in text.contains(x) }
    }
    var dates: [String: String] = [:]  // Writing a date is slow, and many videos are from the same day.
    let date = { (v: Clip) in
      let long = v.at.formatted(.dateTime.weekday(.wide).month(.wide).day().year())
      return long + " " + v.at.formatted(.dateTime.month(.abbreviated).day())
    }
    return shown.filter { v in
      if (f == .maybe) == v.sure { return false }
      if f == .name && v.trick != nil || f == .how && v.kind != .how || f == .me && v.kind != .me { return false }
      if tests.isEmpty { return true }
      let what = v.trick.flatMap { about[$0] } ?? "no name yet"
      let when = dates[v.day] ?? date(v)
      dates[v.day] = when
      let text = [what, v.by, v.note, v.kind?.name ?? "", when].joined(separator: " ").replacing(",", with: "").lowercased()
      return tests.allSatisfy { $0(v, text) }
    }
  }

  struct Series: Identifiable {
    let title: String, learned: Int, of: Int, tricks: [Trick]
    var id: String { title }
  }

  /// Tricks for the page Tricks. Learned ones have their own page, so they are only counted here, until you search.
  func series(_ search: String = "", type: String? = nil) -> [Series] {
    let w = search.words, yours = "Your tricks", title = { (t: Trick) in t.series.isEmpty ? yours : t.series }
    let all = Dictionary(grouping: recent.filter { (type == nil || $0.type == type) && listed($0) }, by: title)
    let order = { (g: String) in g == yours ? "0" : g.hasPrefix("Series") ? "1" + g : "2" + g }
    return all.keys.sorted { order($0) < order($1) }.compactMap { g in
      let found = all[g]!.filter { t in
        if w.isEmpty { return t.status != .learned }
        let text = ([name(t), t.zh, t.note, t.series, t.type] + clips(t).flatMap { [$0.by, $0.note] }).joined(separator: " ").lowercased()
        return w.allSatisfy(text.contains)
      }
      if found.isEmpty && !w.isEmpty { return nil }
      return Series(
        title: g, learned: all[g]!.count { $0.status == .learned }, of: all[g]!.count,
        tricks: g == yours ? found : found.sorted { $0.id < $1.id })
    }
  }

  /// Whether the finder should look at a new video: not too long, and not already looked at on the Mac.
  func wants(_ v: Found) -> Bool { settings.allows(v.seconds, on: day(v.at)) && v.at >= lookFrom ?? .distantPast }

  /// What to add of videos the finder has scored, 0 to 1. Whatever was filmed in the same session as a diabolo video is one
  /// it isn't sure of.
  func judge(_ videos: [Found], _ scores: [String: Float]) -> [(Found, sure: Bool)] {
    let sure = self.videos.filter { $0.sure && !$0.hidden }.map(\.at) + videos.filter { scores[$0.id] ?? 0 >= 0.5 }.map(\.at)
    return videos.compactMap { v in
      guard let s = scores[v.id] else { return nil }  // Its picture couldn't be read: tried again next time.
      return s >= 0.5 ? (v, true) : s >= 0.1 || sure.contains { sameSession($0, v.at) } ? (v, false) : nil
    }
  }

  /// What is filled in for a video now.
  func draft(_ v: Clip) -> Draft { trick(v.trick).map { Draft(trick: $0.id, en: name($0), by: v.by, note: v.note) } ?? Draft() }
}

private func sameSession(_ a: Date, _ b: Date) -> Bool { abs(a.timeIntervalSince(b)) < 30 * 60 }

extension [Found] {
  /// How many of these videos, newest first, to look at together. A session is judged as a whole, so it isn't cut in two.
  func together(least: Int = 30, most: Int = 90) -> Int {
    var n = Swift.min(least, count)
    while n > 0, n < Swift.min(most, count), sameSession(self[n].at, self[n - 1].at) { n += 1 }
    return n
  }
}

extension Settings {
  /// Longer videos can still be added by hand, and shorter ones are accidental taps.
  func allows(_ seconds: Double, on day: String) -> Bool {
    let limit = earlier.map { day < $0.before ? max(longest, $0.longest) : longest } ?? longest
    return seconds >= 1.5 && seconds <= limit
  }
}

// MARK: Changing things

extension Book {
  /// Moves a trick to another list: on top of Working on, or to the end of Up next.
  mutating func move(_ id: String, to s: Status) {
    guard let i = tricks.firstIndex(where: { $0.id == id }), tricks[i].status != s else { return }
    let places = tricks.filter { $0.status == s }.compactMap(\.place)
    tricks[i].status = s
    tricks[i].learnedOn = s == .learned ? day(.now) : nil
    tricks[i].movedAt = Date.now.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))  // As the Mac writes it.
    tricks[i].place = s == .practicing ? (places.min() ?? 2) - 1 : s == .next ? (places.max() ?? 0) + 1 : nil
  }

  /// Puts both lists in this order, after a trick was dragged.
  mutating func arrange(practicing: [String], next: [String]) {
    for (s, ids) in [(Status.practicing, practicing), (.next, next)] {
      for (n, id) in ids.enumerated() {
        move(id, to: s)
        edit(id) { $0.place = Double(n + 1) }
      }
    }
  }

  mutating func edit(_ id: String, _ f: (inout Trick) -> Void) {
    if let i = tricks.firstIndex(where: { $0.id == id }) { f(&tricks[i]) }
  }

  /// Merges one trick into another. Everything from both is kept: videos, names, notes, a link, and the status further along.
  mutating func merge(_ id: String, into: String) {
    guard let from = trick(id), id != into, trick(into) != nil else { return }
    for i in videos.indices where videos[i].trick == id { videos[i].trick = into }
    edit(into) { $0.join(from) }
    tricks.removeAll { $0.id == id }
  }

  /// Deletes a trick without videos. Ones that were taken out lose their name.
  mutating func delete(_ id: String) {
    for i in videos.indices where videos[i].trick == id { videos[i].forget() }
    tricks.removeAll { $0.id == id }
  }

  /// Says what one or several videos show. An empty box leaves several as they are, each with its own teacher and comment.
  mutating func name(_ ids: Set<String>, _ d: Draft, _ kind: Kind, trick: String) {
    let by = d.by.trimmed, one = ids.count == 1
    for i in videos.indices where ids.contains(videos[i].id) {
      videos[i].trick = trick
      videos[i].kind = kind
      videos[i].sure = true
      videos[i].hidden = false
      if one || !by.isEmpty { videos[i].by = by }
      if one { videos[i].note = d.note.trimmed }
    }
  }

  /// Takes the name off again.
  mutating func clear(_ ids: Set<String>) {
    for i in videos.indices where ids.contains(videos[i].id) {
      videos[i].forget()
      videos[i].by = ""
      videos[i].note = ""
    }
  }

  /// Leaves videos out of Diabord, or brings them back with the name they had.
  mutating func hide(_ ids: Set<String>, _ hidden: Bool) {
    for i in videos.indices where ids.contains(videos[i].id) {
      videos[i].hidden = hidden
      if !hidden { videos[i].sure = true }
    }
  }
}

extension Trick {
  mutating func join(_ from: Trick) {
    let order = Status.allCases
    if order.firstIndex(of: from.status)! > order.firstIndex(of: status)! {
      status = from.status
      learnedOn = from.learnedOn
      movedAt = from.movedAt
      place = from.place
    }
    if en.isEmpty { en = from.en }
    if zh.isEmpty { zh = from.zh }
    if link.isEmpty { link = from.link }
    note = [note, from.note].filter { !$0.isEmpty }.joined(separator: "\n")
    added = added || from.added
  }
}

extension Clip {
  mutating func forget() {
    trick = nil
    kind = nil
  }
}
