// Checks the iPhone app's rules on a Mac, without a phone: ios/test.sh. Uses a throwaway folder.
import Foundation

@main @MainActor struct Checks {
  static func main() throws {
    let base = FileManager.default.temporaryDirectory.appending(path: "diabord-phone-\(UUID().uuidString)")
    let library = try Data(contentsOf: URL(filePath: CommandLine.arguments[1]))
    var failed = 0, checks = 0
    func expect(_ ok: Bool, _ what: String, line: Int = #line) {
      checks += 1
      if !ok {
        failed += 1
        print("✗ \(what) (line \(line))")
      }
    }
    func fresh(_ name: String = UUID().uuidString) -> Store { Store(dir: base.appending(path: name), library: library) }
    func found(_ id: String, _ at: String, _ seconds: Double = 9, _ w: Int = 1080, _ h: Int = 1920) -> Found {
      Found(id: id, at: try! Date(at, strategy: .iso8601), seconds: seconds, width: w, height: h)
    }
    func mac(_ made: String, tricks: String = "", videos: String = "", settings: String = "null") -> MacCopy {
      try! Disk.coder.1.decode(
        MacCopy.self,
        from: Data(#"{"diabord":1,"made":"\#(made)","tricks":[\#(tricks)],"videos":[\#(videos)],"settings":\#(settings)}"#.utf8))
    }
    func trick(_ id: String, _ en: String, _ status: String = "", place: String = "null", own: Bool = true) -> String {
      #"{"id":"\#(id)","en":"\#(en)","zh":"","type":"2D","series":"","importance":"","status":"\#(status)","learned_on":null,"note":"","link":"","own":\#(own),"moved_at":"","added":false,"place":\#(place),"mac":true}"#
    }
    func clip(
      _ id: String, _ at: String, _ seconds: Double = 9, trick: String? = nil, kind: String = "how", by: String = "", hidden: Bool = false
    ) -> String {
      #"{"id":"\#(id)","day":"\#(at.prefix(10))","at":"\#(at)","seconds":\#(seconds),"width":1080,"height":1920,"sure":true,"hidden":\#(hidden),"trick":\#(trick.map { "\"\($0)\"" } ?? "null"),"kind":\#(trick == nil ? "null" : "\"\(kind)\""),"by":"\#(by)","note":"","mac":true}"#
    }

    do {  // A new user gets the roadmap, and everything typed survives quitting.
      let s = fresh("a")
      expect(s.book.tricks.count > 35 && s.book.tricks.allSatisfy { !$0.own }, "starts with the roadmap")
      s.add([(found("p1", "2026-12-20T18:00:00Z"), sure: true), (found("p2", "2026-12-20T18:05:00Z"), sure: false)])
      expect(s.book.videos(.all).map(\.id) == ["p1"] && s.book.videos(.maybe).map(\.id) == ["p2"], "unsure videos wait on their own")
      s.name(["p1"], Draft(en: "Elevator 扯鈴", by: "Mei", note: "Tilt first"), .how)
      expect(s.toast?.text == "Saved to a new trick, Elevator 扯鈴", "says what it saved")
      let again = fresh("a")
      expect(again.book.tricks == s.book.tricks && again.book.video("p1")?.by == "Mei", "comes back after quitting")
      expect(again.book.named("elevator 扯鈴")?.id == s.book.video("p1")?.trick, "finds a trick in other capitals")
      s.undo()
      expect(s.book.video("p1")?.trick == nil && s.book.named("Elevator 扯鈴") == nil, "undo takes the new trick away again")
    }
    do {  // Lists: new ones on top of Working on, at the end of Up next. Dragging sets the order.
      let s = fresh()
      for id in ["A2", "A3", "A4"] { s.move(id, to: .practicing) }
      for id in ["D1", "D2"] { s.move(id, to: .next) }
      expect(
        s.book.list(.practicing).map(\.id) == ["A4", "A3", "A2"] && s.book.list(.next).map(\.id) == ["D1", "D2"],
        "new ones land in the right place")
      s.arrange(practicing: ["A4", "D2", "A2"], next: ["A3", "D1"])
      expect(
        s.book.list(.practicing).map(\.id) == ["A4", "D2", "A2"] && s.book.list(.next).map(\.id) == ["A3", "D1"], "dragging keeps the order"
      )
      s.undo()
      expect(s.book.list(.practicing).map(\.id) == ["A4", "A3", "A2"], "undo puts a dragged trick back")
      s.move("A2", to: .learned)
      expect(s.book.trick("A2")?.learnedOn == day(.now) && s.book.list(.practicing).count == 2, "learned leaves the list with today's date")
      s.move("A2", to: .practicing)
      expect(s.book.trick("A2")?.learnedOn == nil, "taking it back clears the date")
    }
    do {  // Adding by name or link.
      let s = fresh()
      expect(s.add("https://youtu.be/abcdefghijk", to: .practicing) != nil, "a link alone needs a name")
      expect(
        s.add("My 3D start https://youtu.be/abcdefghijk", to: .practicing) == nil && s.book.list(.practicing).first?.type == "3D"
          && s.book.list(.practicing).first?.link == "https://youtu.be/abcdefghijk", "name and link in one go")
      let count = s.book.tricks.count
      _ = s.add("my 3d start", to: .next)
      expect(s.book.tricks.count == count && s.book.list(.next).count == 1, "the same name is the same trick")
    }
    do {  // Several at once, taking out, merging, deleting.
      let s = fresh()
      s.add([(found("a", "2026-12-20T18:00:00Z"), sure: true), (found("b", "2026-12-20T18:01:00Z"), sure: true)])
      s.name(["a"], Draft(en: "Twist", by: "Jun"), .how)
      s.name(["a", "b"], Draft(en: "Whip"), .me)
      expect(
        s.book.video("a")?.by == "Jun" && s.book.video("b")?.by == "" && s.book.video("a")?.trick == s.book.video("b")?.trick,
        "several keep their own teacher")
      s.delete(s.book.named("Whip")!.id)
      expect(s.book.named("Whip") != nil, "a trick with videos can't be deleted")
      s.merge(s.book.named("Whip")!.id, into: "D4")
      expect(s.book.video("a")?.trick == "D4" && s.book.named("Whip") == nil, "merging moves the videos")
      expect(s.book.people("ju") == ["Jun"] && s.book.suggestions("feed").contains { $0.id == "D4" }, "suggests people and tricks")
      s.hide(["a"])
      expect(s.book.videos(.all).map(\.id) == ["b"], "taken out of the list")
      expect(s.add([(found("a", "2026-12-20T18:00:00Z"), sure: true)]) == 0, "a video taken out isn't found again")
      expect(s.book.videos(.all, "Dec 20").count == 1 && s.book.videos(.all, "dec 2").isEmpty, "finds a day, not part of a number")
    }
    do {  // From the Mac.
      let s = fresh()
      s.add([(found("phone1", "2026-12-20T18:00:00Z", 9.02), sure: true), (found("phone2", "2026-12-24T18:00:00Z"), sure: true)])
      s.name(["phone2"], Draft(en: "Whip", by: "Mei"), .how)
      s.toast = nil
      s.bringIn(
        mac(
          "2026-12-25T10:00:00Z",
          tricks: trick("u-1", "whip", "practicing", place: "3") + "," + trick("D4", "Feed the Sun", "learned", own: false),
          videos: clip("mac1", "2026-12-20T18:00:00Z", trick: "D4", by: "Jun") + "," + clip("mac9", "2026-11-01T18:00:00Z", trick: "u-1"),
          settings: #"{"theme":"dark","longest":360,"album":true,"earlier":{"before":"2026-12-18","longest":600}}"#))
      expect(s.book.videos.count == 3, "the same video isn't there twice")
      expect(
        s.book.video("mac1")?.trick == "D4" && s.book.video("mac1")?.photo == "phone1", "a name from the Mac lands on the phone's video")
      expect(s.book.video("phone2")?.trick == "u-1", "a trick with the same name becomes the Mac's")
      expect(
        s.book.trick("u-1")?.status == .practicing && s.book.settings.longest == 360 && s.book.settings.theme == .auto,
        "lists and limits come along, the theme doesn't")
      let m = s.match([
        found("phone1", "2026-12-20T18:00:00Z", 9.02), found("phone2", "2026-12-24T18:00:00Z"),
        found("phoneX", "2026-11-01T18:00:01Z", 9.1), found("other", "2026-11-01T18:00:00Z", 30),
      ])
      expect(m.here == 3 && s.book.video("mac9")?.photo == "phoneX", "finds the Mac's videos by time, size and length")
      expect(
        !s.book.wants(found("old", "2026-05-01T10:00:00Z")) && s.book.wants(found("new", "2026-12-24T10:00:00Z", 300))
          && !s.book.wants(found("long", "2026-12-24T10:00:00Z", 400)), "looks only at what the Mac hasn't seen")
      // Changed on the phone after the copy was made: stays. Not changed: the newer copy wins.
      s.name(["mac1"], Draft(en: "Vortex new"), .me)
      s.move("u-1", to: .learned)
      s.bringIn(
        mac(
          "2026-12-25T11:00:00Z", tricks: trick("u-1", "whip", "next", place: "1") + "," + trick("D4", "FTS", own: false),
          videos: clip("mac1", "2026-12-20T18:00:00Z", trick: "D4") + "," + clip("mac9", "2026-11-01T18:00:00Z", trick: "D4", kind: "me")))
      expect(
        s.book.trick(s.book.video("mac1")?.trick)?.en == "Vortex new" && s.book.trick("u-1")?.status == .learned,
        "what you changed on the phone stays")
      expect(
        s.book.trick("D4")?.en == "FTS" && s.book.video("mac9")?.trick == "D4" && s.book.video("mac9")?.photo == "phoneX",
        "the rest follows the Mac")
      // A trick deleted here doesn't come back, one deleted on the Mac goes.
      _ = s.add("Gone soon", to: .none)
      let id = s.book.named("Gone soon")!.id
      s.delete(id)
      let later = Date().addingTimeInterval(3600).ISO8601Format()
      s.bringIn(mac("2026-12-25T11:00:00Z", tricks: trick(id, "Gone soon") + "," + trick("D4", "FTS", own: false)))
      expect(s.book.trick(id) == nil, "deleted on the phone stays deleted")
      s.bringIn(mac(later, tricks: trick("D4", "FTS", own: false)))
      expect(s.book.trick("u-1") == nil && s.book.video("phone2")?.trick == nil, "deleted on the Mac goes, and its videos wait for a name")
    }
    do {  // A damaged file never costs more than the last day.
      let s = fresh("d")
      s.move("A2", to: .practicing)
      s.move("A3", to: .practicing)
      try Data("{oops".utf8).write(to: base.appending(path: "d/diabord.json"))
      let t = fresh("d")
      expect(t.book.list(.practicing).map(\.id) == ["A2"] && t.problem != nil, "brings back the newest good copy and says so")
      expect(
        try FileManager.default.contentsOfDirectory(atPath: base.appending(path: "d").path).contains { $0.hasPrefix("damaged") },
        "keeps the damaged file")
    }
    do {  // Typing is saved shortly after it stops, and at once when the app goes to the background.
      let s = fresh("t")
      s.move("A2", to: .practicing)
      s.edit("A2", typing: true) { $0.note = "Higher" }
      expect(fresh("t").book.trick("A2")?.note == "", "not written on every letter")
      s.finish()
      expect(fresh("t").book.trick("A2")?.note == "Higher", "written when you leave")
    }
    try Cases(fresh: { fresh() }, expect: { expect($0, $1) }).run(URL(filePath: CommandLine.arguments[2]))  // The ones the Mac passes too.
    if CommandLine.arguments.count > 3 {  // The copy the Mac just made.
      let s = fresh(), copy = try Disk.coder.1.decode(MacCopy.self, from: Data(contentsOf: URL(filePath: CommandLine.arguments[3])))
      s.bringIn(copy)
      expect(
        s.book.videos.count == copy.videos.count && s.book.tricks.count >= copy.tricks.count && !copy.tricks.isEmpty,
        "reads a real copy from the Mac")
    }
    try? FileManager.default.removeItem(at: base)
    print(failed == 0 ? "\(checks) checks passed" : "\(failed) of \(checks) checks failed")
    exit(failed == 0 ? 0 : 1)
  }
}
