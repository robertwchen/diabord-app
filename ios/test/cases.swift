// The cases in test/rules.json, on the iPhone app's rules. The Mac and Windows app passes the same ones: test/rules.test.js.
import Foundation

@MainActor struct Cases {
  typealias Line = [String: Any]
  let fresh: () -> Store
  let expect: (Bool, String) -> Void

  func run(_ file: URL) throws {
    let all = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! Line
    for c in all["cases"] as! [Line] {
      let s = fresh(), title = c["case"] as! String
      for step in c["do"] as? [Line] ?? [] {
        let was = s.book, says = change(s, step), refused = step["refused"] as? Bool == true
        if refused { expect(s.book == was, "\(title): \(text(step)) changes nothing") }
        if let want = step["says"] as? String { expect(says == want, "\(title): says “\(want)”, not “\(says)”") }
        Thread.sleep(forTimeInterval: 0.002)  // So no two moves have the same time.
      }
      for q in c["see"] as! [Line] {
        let got = look(s, q), same = (got as! NSObject).isEqual(q["is"])
        expect(same, "\(title): \(text(q)), but it is \(text(got))")
      }
    }
  }
  private func text(_ o: Any) -> String {
    (try? JSONSerialization.data(withJSONObject: o, options: [.fragmentsAllowed, .sortedKeys, .withoutEscapingSlashes])).map {
      String(decoding: $0, as: UTF8.self)
    } ?? "\(o)"
  }
  private func label(_ s: Store, _ t: Trick?) -> Any { t.map { $0.own ? s.book.name($0) : $0.id } ?? NSNull() }
  private func labels(_ s: Store, _ l: [Trick]) -> [Any] { l.map { label(s, $0) } }
  private func id(_ s: Store, _ who: Any?) -> String {
    let who = who as? String ?? "?"
    return s.book.tricks.first { label(s, $0) as? String == who }?.id ?? "no trick “\(who)”"
  }
  private func time(_ on: String) -> Date {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd HH:mm"
    return f.date(from: on)!
  }

  private func films(_ on: [String]) -> [Found] {
    on.enumerated().map { Found(id: "film \($0)", at: time($1), seconds: 9, width: 1080, height: 1920) }
  }

  /// Does one step, and returns what the app says about it.
  private func change(_ s: Store, _ o: Line) -> String {
    let word = { (k: String) in o[k] as? String ?? "" }, list = { (k: String) in o[k] as? [String] ?? [] },
      to = Status(rawValue: word("to")) ?? .none
    let undo = s.toast
    s.toast = nil
    if o["film"] != nil {
      s.add([(Found(id: word("film"), at: time(word("on")), seconds: 9, width: 1080, height: 1920), sure: o["sure"] as? Bool ?? true)])
    } else if o["save"] != nil {
      s.name(
        list("save"), Draft(en: word("name"), type: o["type"] as? String, by: word("by"), note: word("note")), Kind(rawValue: word("kind"))!
      )
    } else if o["add"] != nil {
      _ = s.add(word("add"), to: to)
    } else if o["move"] != nil {
      s.move(id(s, o["move"]), to: to)
    } else if o["drag"] != nil {
      let me = id(s, o["drag"]), before = o["before"] as? String
      var both = [Status.practicing: s.book.list(.practicing).map(\.id), .next: s.book.list(.next).map(\.id)].mapValues {
        $0.filter { $0 != me }
      }
      both[to]!.insert(me, at: before.flatMap { both[to]!.firstIndex(of: id(s, $0)) } ?? both[to]!.count)
      s.arrange(practicing: both[.practicing]!, next: both[.next]!)
    } else if o["edit"] != nil {
      s.edit(id(s, o["edit"])) { t in
        for (k, at) in [("en", \Trick.en), ("zh", \.zh), ("note", \.note), ("link", \.link)] {
          if let v = o[k] as? String { t[keyPath: at] = v }
        }
      }
    } else if o["merge"] != nil {
      s.merge(id(s, o["merge"]), into: id(s, o["into"]))
    } else if o["delete"] != nil {
      s.delete(id(s, o["delete"]))
    } else if o["clear"] != nil {
      s.clear(list("clear"))
    } else if o["hide"] != nil {
      s.hide(list("hide"))
    } else if o["show"] != nil {
      s.hide(list("show"), false)
    } else if o["undo"] != nil {
      s.toast = undo
      s.undo()
    } else {
      expect(false, "unknown: \(text(o))")
    }
    return s.toast?.text ?? ""
  }

  private func look(_ s: Store, _ q: Line) -> Any {
    let word = { (k: String) in q[k] as? String ?? "" }, want = q["is"] as? Line ?? [:]
    let only = { (all: Line) -> Any in all.filter { want[$0.key] != nil } }
    if q["type"] != nil && q["tricks"] == nil { return word("type").guessedType ?? NSNull() }
    if q["youtube"] != nil { return word("youtube").youtube ?? NSNull() }
    if q["typed"] != nil {
      let (en, link) = word("typed").nameAndLink
      return [en, link]
    }
    if q["named"] != nil { return label(s, s.book.named(word("named"))) }
    if q["list"] != nil { return labels(s, s.book.list(Status(rawValue: word("list"))!)) }
    if q["trick"] != nil, let t = s.book.trick(id(s, q["trick"])) {
      return only([
        "en": t.en, "zh": t.zh, "type": t.type, "note": t.note, "link": t.link, "status": t.status.rawValue,
        "learned": t.learnedOn == day(.now),
      ])
    }
    if q["video"] != nil, let v = s.book.video(word("video")) {
      return only(["trick": label(s, s.book.trick(v.trick)), "kind": v.kind?.rawValue ?? NSNull(), "by": v.by, "note": v.note])
    }
    if q["suggest"] != nil {
      return labels(s, s.book.suggestions(word("suggest"), except: q["except"].map { id(s, $0) }, listed: q["listed"] as? Bool ?? false))
    }
    if q["people"] != nil { return s.book.people(word("people")) }
    if q["find"] != nil {
      return s.book.videos(["name": .name, "how": .how, "me": .me, "maybe": .maybe][word("in")] ?? .all, word("find")).map(\.id)
    }
    if q["tricks"] != nil {
      return s.book.series(word("tricks"), type: q["type"] as? String).map { x -> Any in
        q["titles"] != nil ? x.title : [x.title, x.learned, x.of, labels(s, x.tricks)] as [Any]
      }
    }
    if let on = q["together"] as? [String] { return films(on).together(least: q["least"] as! Int, most: q["most"] as! Int) }
    if let scored = q["judge"] as? [[Any]] {
      let films = films(scored.map { $0[0] as! String }), scores = scored.map { ($0[1] as! NSNumber).floatValue }
      let says = Dictionary(
        uniqueKeysWithValues: s.book.judge(films, Dictionary(uniqueKeysWithValues: zip(films.map(\.id), scores))).map {
          ($0.id, $1 ? "sure" : "maybe")
        })
      return films.map { says[$0.id] ?? NSNull() as Any }
    }
    if let seconds = q["wanted"] as? Double {
      let settings = Settings(
        longest: q["longest"] as! Double, earlier: (q["before"] as? String).map { .init(before: $0, longest: q["earlier"] as! Double) })
      return settings.allows(seconds, on: q["filmed"] as? String ?? "2026-12-20")
    }
    expect(false, "unknown: \(text(q))")
    return NSNull()
  }
}
