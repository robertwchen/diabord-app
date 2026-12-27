// Uses the iPhone app like a person would: presses its buttons, types, and checks what comes of it. Only in the test window on a Mac (ios/try-on-mac.sh walk).
#if WALK
  import AVKit
  import SwiftUI

  @MainActor enum Walk {
    static var bad = 0, good = 0
    static var window: UIWindow? {
      UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first {
        !$0.isHidden && $0.rootViewController != nil
      }
    }
    static func say(_ s: String) { FileHandle.standardError.write(Data((s + "\n").utf8)) }
    static func check(_ what: String, _ ok: Bool) {
      if ok { good += 1 } else { bad += 1 }
      say((ok ? "  ok   " : "  BAD  ") + what)
    }

    /// Everything a screen reader could reach now, in every window.
    static func nodes() -> [NSObject] {
      var out: [NSObject] = [], seen = Set<ObjectIdentifier>()
      func go(_ o: NSObject, _ depth: Int) {
        guard depth < 90, seen.insert(ObjectIdentifier(o)).inserted, !o.accessibilityElementsHidden else { return }
        if let v = o as? UIView, v.isHidden || v.alpha < 0.01 { return }
        if o.isAccessibilityElement { out.append(o) }
        var kids = (o.accessibilityElements ?? []).compactMap { $0 as? NSObject }
        if kids.isEmpty {
          let n = o.accessibilityElementCount()
          if n > 0 && n < 5000 { kids = (0..<n).compactMap { o.accessibilityElement(at: $0) as? NSObject } }
        }
        for k in kids { go(k, depth + 1) }
        if let v = o as? UIView { for s in v.subviews { go(s, depth + 1) } }
      }
      for case let s as UIWindowScene in UIApplication.shared.connectedScenes { for w in s.windows where !w.isHidden { go(w, 0) } }
      return out
    }
    static func label(_ o: NSObject) -> String { o.accessibilityLabel ?? "" }
    static func find(_ text: String, exact: Bool = false) -> NSObject? {
      let n = nodes()
      return n.first { label($0) == text } ?? (exact ? nil : n.first { label($0).hasPrefix(text) } ?? n.first { label($0).contains(text) })
    }
    static func wait(_ seconds: Double = 3, until ok: () -> Bool) async -> Bool {
      let end = Date.now.addingTimeInterval(seconds)
      while !ok() {
        if .now > end { return false }
        await rest(80)
      }
      return true
    }
    static func rest(_ ms: Int = 450) async { try? await Task.sleep(for: .milliseconds(ms)) }
    static func press(_ text: String, exact: Bool = false) async {
      guard await wait(until: { find(text, exact: exact) != nil }), let o = find(text, exact: exact) else {
        return check("find “\(text)” among: \(nodes().map(label).filter { !$0.isEmpty }.prefix(40).joined(separator: " | "))", false)
      }
      var ok = o.accessibilityActivate()
      if !ok, let c = o as? UIControl {
        c.sendActions(for: .touchUpInside)
        ok = true
      }  // Buttons at the top of a page.
      await rest()
      if !ok { check("“\(text)” can be pressed (\(Swift.type(of: o)))", false) }
    }
    static func views<T: UIView>(_ kind: T.Type) -> [T] {
      var out: [T] = []
      func go(_ v: UIView) {
        if v.isHidden { return }
        if let t = v as? T { out.append(t) }
        v.subviews.forEach(go)
      }
      for case let s as UIWindowScene in UIApplication.shared.connectedScenes { s.windows.filter { !$0.isHidden }.forEach(go) }
      return out
    }
    /// Types into the box with this hint or this text in it, over what is there. enter: presses Done on the keyboard.
    static func type(_ text: String, into box: String, enter: Bool = false) async {
      let look = { () -> UIView? in
        views(UITextField.self).first { $0.placeholder == box || $0.attributedPlaceholder?.string == box || $0.text == box }
          ?? views(UITextView.self).first { $0.text == box }
      }
      guard await wait(until: { look() != nil }), let v = look(), let b = v as? UIView & UITextInput else {
        return check(
          "a box “\(box)” among: \(views(UITextField.self).map { ($0.placeholder ?? "") + "=" + ($0.text ?? "") }) \(views(UITextView.self).map { $0.text ?? "" })",
          false)
      }
      v.becomeFirstResponder()
      await rest(250)
      b.selectedTextRange = b.textRange(from: b.beginningOfDocument, to: b.endOfDocument)
      if text.isEmpty { b.deleteBackward() } else { for c in text { b.insertText(String(c)) } }
      await rest(300)
      if enter, let f = v as? UITextField {
        f.insertText("\n")
        await rest()
      }
    }
    static func done() async {
      window?.endEditing(true)
      await rest()
    }
    static var film: AVPlayer? {
      func go(_ c: UIViewController) -> AVPlayer? {
        if let p = (c as? AVPlayerViewController)?.player { return p }
        for k in c.children { if let p = go(k) { return p } }
        return c.presentedViewController.flatMap(go)
      }
      return window?.rootViewController.flatMap(go)
    }
    /// How light the page is on screen now, from 0 to 1. Also saves the picture.
    static func light(_ name: String) -> Double {
      guard let w = window else { return -1 }
      let plain = UIGraphicsImageRendererFormat()
      plain.preferredRange = .standard  // The same on every screen, also a very bright one.
      let
        img = UIGraphicsImageRenderer(bounds: w.bounds, format: plain).image { _ in w.drawHierarchy(in: w.bounds, afterScreenUpdates: true)
        }, a = ProcessInfo.processInfo.arguments
      if let i = a.firstIndex(of: "-walk"), a.indices.contains(i + 2) {
        try? img.pngData()?.write(to: URL(filePath: a[i + 2]).appending(path: "\(name).png"))
      }
      var px = [UInt8](repeating: 0, count: 4)
      guard let cg = img.cgImage,
        let g = CGContext(
          data: &px, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return -1 }
      // A spot at the left edge, halfway down.
      g.draw(cg, in: CGRect(x: -6 * img.scale, y: -Double(cg.height) / 2, width: Double(cg.width), height: Double(cg.height)))
      return Double(px[0]) / 255
    }

    static func run(_ s: Store, _ way: Way) async {
      let a = ProcessInfo.processInfo.arguments, part = a.firstIndex(of: "-walk").map { a[$0 + 1] } ?? "app", start = Date.now
      UIView.setAnimationsEnabled(false)
      switch part {
      case "first": await first(s, way)
      case "copy": await copy(s, way)
      case "videos": await videos(s, way)
      case "dark": await dark(s, way)
      default: await app(s, way)
      }
      say("\(part): \(good) ok, \(bad) bad, \(Int(Date.now.timeIntervalSince(start))) s")
      exit(bad == 0 ? 0 : 1)
    }

    // MARK: What is tried

    static func app(_ s: Store, _ way: Way) async {
      let page = { way.paths[way.place]?.last }
      // Working on, and one trick
      await press("Feed the Sun (FTS), ")
      check("a tap on a trick opens it", page() == .trick("D4"))
      await press("Play")
      let moving = await wait { (film?.rate ?? 0) == 1 && (film?.currentTime().seconds ?? 0) > 0.2 }
      check("its lesson plays", moving)
      check("with sound", film?.isMuted == false)
      await press("Half speed")
      check("at half speed", film?.rate == 0.5)
      await press("Full speed")
      check("and full speed again", film?.rate == 1)
      await press("Me 2")
      check("your own tries are one tap away", find("Me, ") != nil)
      await press("Up next", exact: true)
      check("its list can be changed there", s.book.trick("D4")?.status == .next)
      await press("Undo")
      check("Undo puts it back", s.book.trick("D4")?.status == .practicing && s.toast == nil)
      await press("Stop working on it")
      check("the star takes it off", s.book.trick("D4")?.status == Status.none)
      await press("Work on this")
      check("the star puts it on", s.book.trick("D4")?.status == .practicing)
      await type("Sun feed", into: "Feed the Sun (FTS)")
      check("renamed", s.book.trick("D4")?.en == "Sun feed")
      await type("Left stick low.\nSlow start.", into: "Left stick stays low.")
      check("notes with two lines", s.book.trick("D4")?.note == "Left stick low.\nSlow start.")
      await done()
      await rest(600)
      let saved = (try? String(contentsOf: s.disk.dir.appending(path: "diabord.json"), encoding: .utf8)) ?? ""
      check("saved to the file", saved.contains("Sun feed") && saved.contains("Slow start."))
      way.paths = [:]
      await rest()
      // The lists
      await press("Sprinkler: mark as learned")
      check("the circle marks it learned", s.book.trick("C9")?.status == .learned && s.book.trick("C9")?.learnedOn != nil)
      await press("Undo")
      check("and Undo takes that back", s.book.trick("C9")?.status == .practicing && s.book.trick("C9")?.learnedOn == nil)
      await press("Start", exact: true)
      check("Start moves one from Up next", s.book.list(.practicing).count == 5 && s.book.list(.next).count == 1)
      await type("Walk test trick", into: "Add a trick", enter: true)
      check("a new trick goes on top", s.book.list(.practicing).first?.en == "Walk test trick")
      await type("elev", into: "Plan a trick for later")
      await press("Elevator with a twist")
      check("one that exists is suggested", s.book.list(.next).last?.en == "Elevator with a twist")
      let was = s.book.list(.next).count
      await type("https://youtu.be/abcdefghijk", into: "Plan a trick for later", enter: true)
      check("a link without a name is asked about", s.book.list(.next).count == was && find("Type a name in front of the link.") != nil)
      await done()
      let row = nodes().first { label($0).hasPrefix("Vortex, ") }
      say("       swiping offers \(row?.accessibilityCustomActions?.map(\.name) ?? [])")
      if let list = views(UICollectionView.self).first(where: { $0.numberOfSections > 0 && $0.numberOfItems(inSection: 0) > 5 }) {
        let can = (0..<list.numberOfItems(inSection: 0)).filter {
          list.dataSource?.collectionView?(list, canMoveItemAt: IndexPath(item: $0, section: 0)) == true
        }
        let a = s.book.list(.practicing).count, b = s.book.list(.next).count
        check("only tricks can be dragged", can == Array(1...a) + Array(a + 3..<a + 3 + b))
        let top = s.book.list(.practicing).map(\.id)
        list.dataSource?.collectionView?(list, moveItemAt: IndexPath(item: 1, section: 0), to: IndexPath(item: a + 3, section: 0))
        await rest(700)
        check(
          "dragging one below “Up next” plans it",
          s.book.trick(top[0])?.status == .next && s.book.list(.practicing).map(\.id) == Array(top.dropFirst()))
      }
      // Tricks and Learned
      way.place = .tricks
      await rest(700)
      check("the roadmap is there", find("Series") != nil)
      await type("甜甜圈", into: "Trick, 中文, person or note")
      check("a Chinese name finds it", find("Sprinkler, ") != nil && find("Vortex, ") == nil)
      await press("Clear", exact: true)
      check("Clear empties the search", find("Series A") != nil || find("Sprinkler, ") == nil)
      await done()
      await press("1D", exact: true)
      check("a type with no tricks says so", find("No tricks match.") != nil)
      await press("All", exact: true)
      way.place = .learned
      await rest(700)
      check("learned tricks are listed", s.book.list(.learned).count == 3 && find("learned, put back in Working on") != nil)
    }

    /// Dark reaches every screen, also the ones that were open before.
    static func dark(_ s: Store, _ way: Way) async {
      let page = { way.paths[way.place]?.last }
      for p in Place.allCases {
        way.place = p
        await rest(500)
      }
      for (theme, name) in [(Theme.dark, "Dark"), (.light, "Light")] {
        way.place = .practice
        await rest()
        await press("Settings", exact: true)
        check("Settings opens", page() == .settings)
        await press(name, exact: true)
        check("\(name) is saved", s.book.settings.theme == theme)
        var wrong: [String] = []
        let look = { (screen: String) in
          let from = Date.now,
            right = {
              let l = light("\(name) \(screen)")
              return theme == .dark ? l <= 0.25 : l >= 0.9
            }
          if await !wait(5, until: right) {
            wrong.append(screen)
          } else if Date.now > from + 0.5 {
            print("    \(name) \(screen) took \(Int(Date.now.timeIntervalSince(from) * 1000)) ms")
          }
        }
        await look("Settings")
        way.paths = [:]
        await rest()
        for p in Place.allCases {
          way.place = p
          await rest(500)
          await look(p.name)
        }
        check("\(name) on every screen \(wrong.joined(separator: ", "))", wrong.isEmpty)
      }
      way.place = .practice
      await rest()
      await press("Settings", exact: true)
      await press("6 min")
      check("longer videos can be looked for", s.book.settings.longest == 360)
    }

    static func videos(_ s: Store, _ way: Way) async {
      let naming = { () -> [String] in if case .name(let ids, _) = way.paths[.videos]?.last { ids } else { [] } }
      way.place = .videos
      await rest(900)
      let new = s.book.videos(.name), first = new.first { $0.seconds < 180 }!.id
      way.open(.name([new.first { $0.seconds > 180 }!.id], among: []))
      await rest()
      check("a long one waits for a tap", film == nil && find("Play 4:00") != nil)
      way.paths = [:]
      await rest()
      await press("\(s.book.video(first)!.seconds.clock), No name yet")
      check("a tap on a video opens it", naming() == [first])
      let moving = await wait(8) { (film?.rate ?? 0) > 0 && film?.isMuted == true }
      check("it plays by itself, silent", moving)
      await press("Pause", exact: true)
      check("a tap stops it", film?.rate == 0)
      await press("Play", exact: true)
      check("and starts it", film?.rate == 1)
      await type("Walk trick", into: "Which trick is this?")
      await press("3D", exact: true)
      await type("Mei", into: "Who taught you? (optional)")
      await done()
      _ = light("Naming")
      await press("Taught to me", exact: true)
      let made = s.book.video(first), trick = s.book.trick(made?.trick)
      check(
        "saved with its trick, type and teacher",
        trick?.en == "Walk trick" && trick?.type == "3D" && made?.kind == .how && made?.by == "Mei")
      let second = naming().first ?? ""
      check("goes on to the next one without a name", second != first && s.book.video(second) != nil && s.book.video(second)?.trick == nil)
      await type("sprin", into: "Which trick is this?")
      await press("Sprinkler")
      await press("Me", exact: true)
      check("a trick you have can be picked", s.book.video(second)?.trick == "C9" && s.book.video(second)?.kind == .me)
      check("your own video gets no teacher", s.book.video(second)?.by == "")
      await press("Undo")
      check("Undo takes the name off again", s.book.video(second)?.trick == nil)
      way.paths = [:]
      await rest(600)
      await press("To name")
      check("only videos without a name", find("No name yet") != nil && !nodes().contains { label($0).contains("Walk trick") })
      await press("All", exact: true)
      await type("walk", into: "Trick, person, note or date")
      check("search finds the new name", find("Walk trick") != nil && find("No name yet") == nil)
      await press("Clear", exact: true)
      await done()
      await press("Select several")
      let two = s.book.videos(.name).prefix(2).map(\.id)
      for o in nodes().filter({ label($0).contains("No name yet") }).prefix(2) {
        _ = o.accessibilityActivate()
        await rest(200)
      }
      check("two are selected", find("2 selected") != nil)
      await press("Name", exact: true)
      check("several get one name", Set(naming()) == Set(two))
      await type("Park", into: "Which trick are they?")
      await done()
      await press("Me", exact: true)
      check("both are saved, and it goes back", two.allSatisfy { s.book.trick(s.book.video($0)?.trick)?.en == "Park" } && naming().isEmpty)
      await press("Select several")
      await press("No name yet")
      await press("Not diabolo")
      check("one can be taken out", s.book.videos.filter(\.hidden).count == 1)
      let gone = s.book.videos.first(where: \.hidden)?.id ?? ""
      way.open(.takenOut)
      await rest(600)
      await press("Bring back")
      check("and brought back", s.book.video(gone)?.hidden == false)
    }

    static func first(_ s: Store, _ way: Way) async {
      check("a new phone starts with the roadmap", s.book.tricks.count > 30 && s.book.videos.isEmpty && s.book.list(.practicing).isEmpty)
      way.place = .videos
      await rest(700)
      _ = light("First")
      check("Photos isn’t asked for before you say so", find("Look in Photos") != nil)
      await press("I already use Diabord on a Mac")
      check("names from a Mac can come first", way.paths[.videos]?.last == .settings && find("Choose the file") != nil)
      way.paths = [:]
      await rest()
      await press("Look in Photos")
      let over = await wait(30) { !s.book.videos.isEmpty || find("Nothing here yet") != nil }
      check("then it looks (\(s.book.videos.count) of the drawn videos, \(s.toast?.text ?? "no message"))", over)
    }

    static func copy(_ s: Store, _ way: Way) async {
      // A question like this one is drawn by the Mac here, so it is answered through its button instead of on the screen.
      let question = { () -> UIAlertController? in
        for case let w as UIWindowScene in UIApplication.shared.connectedScenes {
          for x in w.windows {
            var c = x.rootViewController
            while let n = c {
              if let a = n as? UIAlertController { return a }
              c = n.presentedViewController
            }
          }
        }
        return nil
      }
      let asked = await wait(12) { question() != nil }, tricks = s.book.tricks.count
      check(
        "a file from the Mac asks first: \(question()?.title ?? "") \(question()?.message ?? "")",
        asked && s.book.videos.contains { $0.by == "小美" } == false && tricks > 0)
      guard asked, let q = question(), let yes = q.actions.first(where: { $0.title == "Bring in" }), let act = yes.value(forKey: "handler")
      else { return check("it offers Bring in", false) }
      check("and can be turned down", q.actions.contains { $0.title == "Not now" })
      typealias Act = @convention(block) (UIAlertAction) -> Void
      unsafeBitCast(act as AnyObject, to: Act.self)(yes)
      q.dismiss(animated: false)
      await rest()
      let here = await wait {
        s.book.tricks.contains { $0.en == "Elevator" && $0.type == "3D" } && s.book.videos.contains { $0.by == "小美" }
      }
      check("and brings its names", here)
      let told = await wait { s.toast?.text.contains("on this iPhone") == true }
      check("and says how many are here (\(s.toast?.text ?? "nothing"))", told)
    }
  }
#endif
