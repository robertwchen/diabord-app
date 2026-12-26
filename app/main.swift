// Diabord.app: a window around Diabord's local server. It starts the server, lets it read Photos (photos.swift), and stops it when you quit.
import AppKit
import WebKit

// Built from source, the app runs the code in its folder with this Mac's Node. The download has both inside.
let helpers = Bundle.main.bundlePath + "/Contents/Helpers"
let code = Bundle.main.object(forInfoDictionaryKey: "DiabordHome") as? String ?? Bundle.main.resourcePath!
let node = Bundle.main.object(forInfoDictionaryKey: "DiabordNode") as? String ?? helpers + "/node"

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
  let server = Process(), stdin = Pipe(), stdout = Pipe(), key = secret()
  var window: NSWindow!, web: WKWebView!, base = ""

  func applicationDidFinishLaunching(_ n: Notification) {
    // One Diabord at a time, so two never write to the same data.
    if let other = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier!).first(where: { $0 != .current }) {
      other.activate()
      exit(0)
    }
    let c = WKWebViewConfiguration()
    c.mediaTypesRequiringUserActionForPlayback = []
    c.preferences.isElementFullscreenEnabled = true
    c.userContentController.add(self, name: "theme")
    web = WKWebView(frame: .zero, configuration: c)
    web.navigationDelegate = self
    web.uiDelegate = self
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1160, height: 820),
                      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Diabord"
    window.contentMinSize = NSSize(width: 420, height: 480)
    window.contentView = web
    window.isReleasedWhenClosed = false
    window.backgroundColor = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 0.122, green: 0.125, blue: 0.137, alpha: 1) : .white }
    web.underPageBackgroundColor = window.backgroundColor
    wear(UserDefaults.standard.string(forKey: "theme") ?? "auto") // Kept here too, so the window opens in the right color.
    window.center()
    window.setFrameAutosaveName("Diabord")
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)

    // Tests bring made-up Photos, and their own port and data folder, which the server reads itself.
    if let made = ProcessInfo.processInfo.environment["DIABORD_PHOTOS"] { return start(try! JSONSerialization.jsonObject(with: Data(made.utf8))) }
    startPhotos { self.start(["port": $0, "token": token]) }
  }

  /// Starts the server. The page's key and the way to Photos go through a pipe, so no other program can read them. It answers with its port.
  func start(_ photos: Any) {
    server.executableURL = URL(fileURLWithPath: node)
    server.arguments = ["--disable-warning=ExperimentalWarning", code + "/server/index.js"]
    server.currentDirectoryURL = URL(fileURLWithPath: code)
    server.standardInput = stdin // The server quits when this closes, even if this app crashes.
    server.standardOutput = stdout
    do { try server.run() } catch { return stop("Node.js is missing at \(node).") }
    let hello = try! JSONSerialization.data(withJSONObject: ["key": key, "photos": photos, "finder": helpers + "/finder"])
    try? stdin.fileHandleForWriting.write(contentsOf: hello + Data("\n".utf8))
    var got = Data()
    stdout.fileHandleForReading.readabilityHandler = { f in
      let d = f.availableData
      got.append(d)
      guard d.isEmpty || d.last == 10 else { return }
      f.readabilityHandler = nil
      let answer = (try? JSONSerialization.jsonObject(with: got)) as? [String: Any]
      DispatchQueue.main.async {
        guard let port = answer?["port"] as? Int else { return self.stop(answer?["error"] as? String ?? "Its server stopped right away.") }
        self.base = "http://127.0.0.1:\(port)"
        self.web.load(URLRequest(url: URL(string: self.base + "/open?key=" + self.key)!))
      }
    }
  }

  /// The page says which theme was picked, so the title bar and menus match it. "auto" follows the Mac.
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let theme = m.body as? String else { return }
    UserDefaults.standard.set(theme, forKey: "theme")
    wear(theme)
  }
  func wear(_ theme: String) { window.appearance = theme == "dark" ? NSAppearance(named: .darkAqua) : theme == "light" ? NSAppearance(named: .aqua) : nil }
  @objc func openSettings() { web.evaluateJavaScript("openSettings()") }

  func stop(_ why: String) {
    let a = NSAlert(); a.messageText = "Diabord can’t open"; a.informativeText = why; a.runModal()
    NSApp.terminate(nil)
  }

  // Tutorial links open in the normal browser; everything else stays on this Mac.
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let u = a.request.url, ["http", "https"].contains(u.scheme) { NSWorkspace.shared.open(u) }
    return nil
  }
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    let u = a.request.url?.absoluteString ?? ""
    let tutorial = a.targetFrame?.isMainFrame == false && u.hasPrefix("https://www.youtube-nocookie.com/embed/")
    decisionHandler(a.targetFrame == nil || tutorial || u.hasPrefix(base + "/") || u == "about:blank" ? .allow : .cancel)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }
  /// Saves anything typed in the last moment before quitting.
  func applicationShouldTerminate(_ a: NSApplication) -> NSApplication.TerminateReply {
    guard server.isRunning, web.url != nil else { return .terminateNow }
    var answered = false
    let quit = { if !answered { answered = true; NSApp.reply(toApplicationShouldTerminate: true) } }
    web.callAsyncJavaScript("await window.finish?.()", in: nil, in: .page) { _ in quit() }
    DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: quit)
    return .terminateLater
  }
  func applicationWillTerminate(_ n: Notification) {
    guard server.isRunning else { return }
    server.terminate()
    server.waitUntilExit()
  }
}

let menu = NSMenu()
func add(_ title: String, _ items: [(String, Selector, String)]) {
  let m = NSMenu(title: title), i = NSMenuItem()
  for (t, s, k) in items { m.addItem(withTitle: t, action: s, keyEquivalent: k) }
  i.submenu = m; menu.addItem(i)
}
add("Diabord", [("About Diabord", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), ("Settings…", #selector(App.openSettings), ","),
                ("Hide Diabord", #selector(NSApplication.hide(_:)), "h"), ("Quit Diabord", #selector(NSApplication.terminate(_:)), "q")])
add("Edit", [("Undo", Selector(("undo:")), "z"), ("Redo", Selector(("redo:")), "Z"), ("Cut", #selector(NSText.cut(_:)), "x"),
             ("Copy", #selector(NSText.copy(_:)), "c"), ("Paste", #selector(NSText.paste(_:)), "v"), ("Select All", #selector(NSText.selectAll(_:)), "a")])
add("View", [("Reload", #selector(WKWebView.reload(_:)), "r"), ("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "")])
add("Window", [("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), ("Close", #selector(NSWindow.performClose(_:)), "w")])

signal(SIGPIPE, SIG_IGN) // If the server stops early, say so instead of closing without a word.
let delegate = App()
NSApplication.shared.setActivationPolicy(.regular)
NSApplication.shared.mainMenu = menu
NSApplication.shared.delegate = delegate
NSApplication.shared.run()
