// Brings in the tricks and names from the Mac, and finds the Mac's videos in this iPhone's Photos.
import Foundation

/// What `npm run phone` writes on the Mac.
struct MacCopy: Decodable { let diabord: Int, made: Date, tricks: [Trick], videos: [Clip], settings: Settings? }

/// Photos gives a video another ID on every device, but its time, size and length stay the same.
private protocol Filmed {
  var at: Date { get }
  var seconds: Double { get }
  var width: Int { get }
  var height: Int { get }
}
extension Clip: Filmed {}
extension Found: Filmed {}
extension Filmed {
  fileprivate func same(_ b: some Filmed) -> Bool {
    abs(at.timeIntervalSince(b.at)) < 1.5 && width == b.width && height == b.height && abs(seconds - b.seconds) < 0.2
  }
  fileprivate func apart(_ b: some Filmed) -> Double { abs(at.timeIntervalSince(b.at)) + abs(seconds - b.seconds) }
}

extension Book {
  /// What you changed on this iPhone after the copy was made stays. The rest becomes what it is on the Mac.
  mutating func bringIn(_ copy: MacCopy) {
    let newer = { (d: Date?) in (d ?? .distantPast) > copy.made }

    // Tricks. One made on this iPhone with the same name becomes the Mac's.
    var here = Dictionary(uniqueKeysWithValues: tricks.map { ($0.id, $0) }), renamed: [String: String] = [:], new = Book()
    for var t in copy.tricks where !newer(gone[t.id]) {
      if let mine = here.removeValue(forKey: t.id), newer(mine.changed) {
        t = mine
        t.mac = true
      }
      new.tricks.append(t)
    }
    let fromMac = Book(tricks: new.tricks)
    for mine in tricks where here[mine.id] != nil && mine.own && mine.mac != true {  // The rest was deleted on the Mac.
      if let t = fromMac.named(mine.en) {
        renamed[mine.id] = t.id
        new.edit(t.id) { $0.join(mine) }
      } else {
        new.tricks.append(mine)
      }
    }

    // Videos.
    var mine = videos
    for var v in copy.videos {
      if let i = mine.firstIndex(where: { $0.id == v.id }) ?? mine.firstIndex(where: { $0.mac != true && $0.same(v) }) {
        var m = mine.remove(at: i)
        if newer(m.changed) {
          m.id = v.id
          m.mac = true
          v = m
        } else {
          v.photo = m.photo
        }
      }
      new.videos.append(v)
    }
    new.videos += mine
    let left = Set(new.tricks.map(\.id))
    for i in new.videos.indices {
      if let to = new.videos[i].trick.flatMap({ renamed[$0] }) { new.videos[i].trick = to }
      if let t = new.videos[i].trick, !left.contains(t) { new.videos[i].forget() }
    }

    tricks = new.tricks
    videos = new.videos
    if let s = copy.settings {
      settings.longest = s.longest
      settings.earlier = s.earlier
    }
    lookFrom = copy.made.addingTimeInterval(-3 * 86400)  // The last days again: they may not have reached the Mac yet.
  }

  /// Gives every video its ID in this iPhone's Photos.
  mutating func match(_ all: [Found]) {
    let ids = Set(all.map(\.id)), times = Dictionary(grouping: all) { Int($0.at.timeIntervalSince1970) }
    var used = Set(videos.compactMap(\.photo)).intersection(ids)
    for i in videos.indices where !(videos[i].photo.map(ids.contains) ?? false) {
      let v = videos[i], s = Int(v.at.timeIntervalSince1970)
      let hits = (s - 2...s + 2).flatMap { times[$0] ?? [] }.filter { !used.contains($0.id) && $0.same(v) }
      let best = hits.min { $0.apart(v) < $1.apart(v) }
      videos[i].photo = best?.id
      if let best { used.insert(best.id) }
    }
  }
}
