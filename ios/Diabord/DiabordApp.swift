// Diabord on the iPhone: Working on, Videos, Tricks, Learned. The same lists and rules as on the Mac.
import AVFoundation
import SwiftUI

enum Page: Hashable {
  case trick(String)
  case name([String], among: [String])
  case takenOut, settings
}

/// Which tab is open, and the pages opened on top of it.
@MainActor @Observable final class Way {
  var place = Place.practice
  var paths: [Place: [Page]] = [:]
  func open(_ p: Page) { paths[place, default: []].append(p) }
  func back() { _ = paths[place]?.popLast() }
  /// Goes on to another page without adding one more to go back through.
  func instead(_ p: Page) {
    if paths[place]?.isEmpty == false { paths[place]!.removeLast() }
    open(p)
  }
}

@main struct DiabordApp: App {
  @State private var store: Store
  @State private var finder: Finder
  @State private var way = Way()
  @Environment(\.scenePhase) private var phase
  @State private var offer: MacCopy?

  init() {
    let read = { (name: String) in Bundle.main.url(forResource: name, withExtension: "json").flatMap { try? Data(contentsOf: $0) } }
    var photos: PhotoSource = ApplePhotos(), dir = URL.applicationSupportDirectory.appending(path: "Diabord")
    #if DEBUG
      if Demo.on {
        photos = Demo()
        dir = .temporaryDirectory.appending(path: "Diabord demo \(ProcessInfo.processInfo.processIdentifier)")
        try? FileManager.default.removeItem(at: dir)
      }
    #endif
    let s = Store(dir: dir, library: read("library") ?? Data())
    #if DEBUG
      if Demo.on { Demo.fill(s) }
    #endif
    _store = State(initialValue: s)
    _finder = State(initialValue: Finder(store: s, photos: photos, model: read("model")))
    // Lessons are heard with the silent switch on, and music keeps playing.
    try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
  }

  var body: some Scene {
    WindowGroup {
      Tabs()
        .onAppear { wear(store.book.settings.theme) }.onChange(of: store.book.settings.theme) { _, t in wear(t) }
        .tint(Color.link)
        .onOpenURL { url in offer = readCopy(url, store) }
        .modifier(BringIn(offer: $offer))
        .onChange(of: phase, initial: true) { _, now in
          if now == .active { Task { await finder.look() } } else { store.finish() }
        }
        #if DEBUG
          .task { await Demo.tour(store, way) }
        #endif
        .environment(store).environment(finder).environment(way)  // Last, so everything above has them too.
    }
  }
}

/// Light, dark or like the iPhone, for the whole window. Set there because lists on screen kept their old colors otherwise.
@MainActor func wear(_ t: Theme) {
  for case let s as UIWindowScene in UIApplication.shared.connectedScenes {
    for w in s.windows { w.overrideUserInterfaceStyle = t == .auto ? .unspecified : t == .dark ? .dark : .light }
  }
}

struct Tabs: View {
  @Environment(Way.self) private var way
  @Environment(Store.self) private var store
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    @Bindable var way = way
    TabView(selection: $way.place) {
      Tab(Place.practice.name, systemImage: "star.fill", value: Place.practice) { Pages(place: .practice, scheme: scheme) { WorkingOn() } }
      Tab(Place.videos.name, systemImage: "play.rectangle", value: Place.videos) { Pages(place: .videos, scheme: scheme) { Videos() } }
      Tab(value: Place.tricks) {
        Pages(place: .tricks, scheme: scheme) { Tricks() }
      } label: {
        Label {
          Text(Place.tricks.name)
        } icon: {
          Image(uiImage: Spool.tab)
        }
      }
      Tab(Place.learned.name, systemImage: "checkmark.circle", value: Place.learned) {
        Pages(place: .learned, scheme: scheme) { Learned() }
      }
    }
    .overlay(alignment: .bottom) { Message().padding(.bottom, 62) }
    #if targetEnvironment(macCatalyst)
      .environment(\.horizontalSizeClass, .compact).onAppear {  // Only for trying the iPhone layout on a Mac (ios/try-on-mac.sh).
        for case let w as UIWindowScene in UIApplication.shared.connectedScenes {
          w.sizeRestrictions?.minimumSize = CGSize(width: 393, height: 852)
          w.sizeRestrictions?.maximumSize = CGSize(width: 393, height: 852)
        }
      }
    #endif
  }
}

/// One tab and the pages that open on top of it.
struct Pages<Root: View>: View {
  @Environment(Way.self) private var way
  let place: Place, scheme: ColorScheme
  @ViewBuilder var root: Root
  var body: some View {
    NavigationStack(
      path: Binding {
        way.paths[place] ?? []
      } set: {
        way.paths[place] = $0
      }
    ) {
      root.page().navigationDestination(for: Page.self) { p in
        Group {
          switch p {
          case .trick(let id): TrickPage(id: id)
          case .name(let ids, let among): NamePage(ids: ids, among: among)
          case .takenOut: TakenOut()
          case .settings: SettingsPage()
          }
        }.page()
      }
    }.environment(\.colorScheme, scheme)  // Handed on, because lists that were not on screen could keep their old colors.
  }
}

/// What just happened, with Undo. Goes away by itself.
struct Message: View {
  @Environment(Store.self) private var store
  var body: some View {
    VStack(spacing: 8) {
      if let p = store.problem { bubble(p, "Close") { store.problem = nil } }
      if let t = store.toast {
        bubble(t.text, t.was == nil ? "Close" : "Undo") { if t.was == nil { store.toast = nil } else { store.undo() } }
          .task(id: t) {
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled, store.toast == t { store.toast = nil }
          }
      }
    }.padding(.horizontal, 14).animation(.snappy(duration: 0.2), value: store.toast)
  }
  private func bubble(_ text: String, _ label: String, act: @escaping () -> Void) -> some View {
    HStack(spacing: 14) {
      Text(text).font(.subheadline).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading)
      Button(label, action: act).font(.subheadline.weight(.semibold)).foregroundStyle(Color.link)
    }.padding(.horizontal, 16).padding(.vertical, 13).background(Color.bg, in: .rect(cornerRadius: 14)).overlay {
      RoundedRectangle(cornerRadius: 14).stroke(Color.line)
    }.shadow(color: .black.opacity(0.16), radius: 14, y: 5).transition(.move(edge: .bottom).combined(with: .opacity))
  }
}

/// Reads a file made by `npm run phone`.
@MainActor func readCopy(_ url: URL, _ store: Store) -> MacCopy? {
  let open = url.startAccessingSecurityScopedResource()
  defer { if open { url.stopAccessingSecurityScopedResource() } }
  if let data = try? Data(contentsOf: url), let c = try? Disk.coder.1.decode(MacCopy.self, from: data), c.diabord == 1 { return c }
  store.problem = "That file isn’t a copy from Diabord on a Mac."
  return nil
}

/// Asks before a copy from the Mac comes in, and says how many of its videos are on this iPhone.
struct BringIn: ViewModifier {
  @Environment(Store.self) private var store
  @Environment(Finder.self) private var finder
  @Binding var offer: MacCopy?
  func body(content: Content) -> some View {
    content.alert(
      "Bring in your tricks from the Mac?",
      isPresented: Binding {
        offer != nil
      } set: {
        if !$0 { offer = nil }
      }, presenting: offer
    ) { c in
      Button("Bring in") { Task { await bring(c) } }
      Button("Not now", role: .cancel) {}
    } message: { c in
      Text(
        "\(c.tricks.count) tricks and \(c.videos.filter { !$0.hidden }.count) videos, copied \(c.made.formatted(date: .abbreviated, time: .shortened)). Anything you changed on this iPhone since then stays."
      )
    }
  }
  private func bring(_ c: MacCopy) async {
    store.bringIn(c)
    if finder.access == .unknown { await finder.allow() }
    let m = store.match(await finder.photos.all())
    store.toast = Toast(
      text: m.here == m.of ? "All \(m.of) videos are on this iPhone too." : "\(m.here) of \(m.of) videos are on this iPhone.", was: nil)
    await finder.look()
  }
}
