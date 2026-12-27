// The look: the same colors, icons and rows as on the Mac (public/style.css).
import SwiftUI

extension Color {
  private static func pair(_ light: UInt32, _ dark: UInt32) -> Color {
    Color(
      UIColor { t in
        let h = t.userInterfaceStyle == .dark ? dark : light
        return UIColor(red: CGFloat(h >> 16 & 255) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1)
      })
  }
  static let bg = pair(0xFFFFFF, 0x1F2023), side = pair(0xF6F7F8, 0x2B2C31), ink = pair(0x25272B, 0xECECEE),
    mute = pair(0x62676E, 0xA5A9B0), line = pair(0xE6E8EB, 0x36383D), sel = pair(0xE3E6EA, 0x3A3C42)
  static let link = pair(0x1D6BE0, 0x78AEFF), on = pair(0xFFFFFF, 0x14161A), done = pair(0x23874A, 0x63C98A),
    alarm = pair(0xC0323F, 0xFF8A93)
  static let star = pair(0xF5B800, 0xF5B800), film = pair(0xE0475B, 0xE0475B), spool = pair(0x4F7FBF, 0x6F9BD6)
}

/// A diabolo from the side, as in the Mac app's sidebar.
struct Spool: Shape {
  func path(in r: CGRect) -> Path {
    let k = min(r.width, r.height) / 20, o = CGPoint(x: r.midX - 10 * k, y: r.midY - 10 * k),
      p = { (x: Double, y: Double) in CGPoint(x: o.x + x * k, y: o.y + y * k) }
    return Path { d in
      for x in [2.2, 17.8] {
        d.move(to: p(x, 3.4))
        d.addLine(to: p(x, 16.6))
      }
      for (y, m, e) in [(4.0, 8.4, 9.0), (16.0, 11.6, 11.0)] {
        d.move(to: p(2.2, y))
        d.addCurve(to: p(8.8, e), control1: p(6.8, y), control2: p(6.6, m))
        d.addLine(to: p(11.2, e))
        d.addCurve(to: p(17.8, y), control1: p(13.4, m), control2: p(13.2, y))
      }
    }
  }
  @MainActor static let tab: UIImage = {
    let r = ImageRenderer(
      content: Spool().stroke(style: StrokeStyle(lineWidth: 1.9, lineCap: .round, lineJoin: .round)).frame(width: 25, height: 25))
    r.scale = 3
    return (r.uiImage ?? UIImage()).withRenderingMode(.alwaysTemplate)
  }()
}

enum Place: Hashable, CaseIterable {
  case practice, videos, tricks, learned
  var name: String {
    switch self {
    case .practice: "Working on"
    case .videos: "Videos"
    case .tricks: "Tricks"
    case .learned: "Learned"
    }
  }
  @MainActor @ViewBuilder var icon: some View {
    switch self {
    case .practice: Image(systemName: "star.fill").foregroundStyle(Color.star)
    case .videos: Image(systemName: "play.rectangle").foregroundStyle(Color.film)
    case .tricks:
      Spool().stroke(Color.spool, style: StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round)).frame(width: 25, height: 25)
    case .learned: Image(systemName: "checkmark.circle").foregroundStyle(Color.done)
    }
  }
}

/// The large name on top of a screen, with its icon.
struct Header<End: View>: View {
  let place: Place
  @ViewBuilder var end: End
  var body: some View {
    HStack(spacing: 10) {
      place.icon.font(.title2.weight(.semibold)).accessibilityHidden(true)
      Text(place.name).font(.largeTitle.bold()).tracking(-0.4).accessibilityAddTraits(.isHeader)
      Spacer(minLength: 8)
      end
    }.padding(.top, 6)
  }
}
extension Header where End == EmptyView { init(place: Place) { self.init(place: place) { EmptyView() } } }

/// A blue heading with a line under it.
struct Heading: View {
  let text: String
  var count = ""
  init(_ text: String, _ count: String = "") {
    self.text = text
    self.count = count
  }
  var body: some View {
    VStack(spacing: 7) {
      HStack(alignment: .firstTextBaseline) {
        Text(text).font(.headline).foregroundStyle(Color.link)
        Spacer()
        Text(count).font(.footnote).foregroundStyle(Color.mute)
      }
      Color.line.frame(height: 1)
    }.accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
  }
}

extension View {
  /// The app's page: its background, and no title bar of its own until a page asks for one.
  func page() -> some View {
    background(Color.bg).foregroundStyle(Color.ink).toolbarBackground(Color.bg, for: .navigationBar).navigationBarTitleDisplayMode(.inline)
  }
  /// A row in a list, without the system's lines and spacing.
  func bare(_ top: CGFloat = 0, _ bottom: CGFloat = 0) -> some View {
    listRowSeparator(.hidden).listRowBackground(Color.bg).listRowInsets(EdgeInsets(top: top, leading: 18, bottom: bottom, trailing: 18))
  }
  func field() -> some View { padding(.horizontal, 12).padding(.vertical, 10).background(Color.side, in: .rect(cornerRadius: 10)) }
}

struct Quiet: ButtonStyle {  // A soft grey button with a blue label.
  func makeBody(configuration c: Configuration) -> some View {
    c.label.font(.subheadline.weight(.medium)).foregroundStyle(Color.link).padding(.horizontal, 14).frame(minHeight: 36).background(
      c.isPressed ? Color.sel : Color.side, in: .rect(cornerRadius: 9)
    ).contentShape(.rect)
  }
}
struct Big: ButtonStyle {  // The two buttons under a video.
  var main = true
  func makeBody(configuration c: Configuration) -> some View {
    c.label.font(.headline).foregroundStyle(main ? Color.on : Color.ink).frame(maxWidth: .infinity, minHeight: 52).background(
      main ? Color.link : Color.sel, in: .rect(cornerRadius: 14)
    ).opacity(c.isPressed ? 0.75 : 1).contentShape(.rect)
  }
}

/// Choices next to each other, one of them on. Scrolls sideways when there are too many for the screen.
struct Choice<T: Hashable>: View {
  let options: [(T, String)]
  let on: T
  let pick: (T) -> Void
  var body: some View {
    ScrollView(.horizontal) {
      HStack(spacing: 0) {
        ForEach(options, id: \.0) { value, label in
          Button {
            pick(value)
          } label: {
            Text(label).font(.subheadline.weight(value == on ? .semibold : .regular)).padding(.horizontal, 9.5).frame(minHeight: 34)
              .background {
                if value == on { RoundedRectangle(cornerRadius: 8).fill(Color.bg).shadow(color: .black.opacity(0.12), radius: 1.5, y: 1) }
              }.contentShape(.rect)
          }.buttonStyle(.plain).accessibilityAddTraits(value == on ? .isSelected : [])
        }
      }.padding(3).background(Color.side, in: .rect(cornerRadius: 11))
    }.scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
  }
}

/// Small rounded choices that fill in a box, such as tricks or people.
struct Chips: View {
  let items: [(String, String)]
  let pick: (String) -> Void
  var body: some View {
    ScrollView(.horizontal) {
      HStack(spacing: 7) {
        ForEach(items, id: \.0) { id, label in
          Button {
            pick(id)
          } label: {
            Text(label).font(.subheadline).lineLimit(1).padding(.horizontal, 13).frame(minHeight: 36).overlay {
              Capsule().stroke(Color.line, lineWidth: 1)
            }.contentShape(.capsule)
          }.buttonStyle(.plain)
        }
      }.padding(1)
    }.scrollIndicators(.hidden)
  }
}

/// A trick that fits what is typed in a box.
struct Hit: View {
  @Environment(Store.self) private var store
  let trick: Trick
  var end = ""
  var body: some View {
    HStack {
      Text(store.book.name(trick)).lineLimit(1)
      Text(trick.en.isEmpty ? "" : trick.zh).font(.subheadline).foregroundStyle(Color.mute).lineLimit(1)
      Spacer()
      Text(end).font(.footnote).foregroundStyle(Color.mute)
    }.frame(minHeight: 42).contentShape(.rect)
  }
}

/// A preview picture from Photos.
struct Picture: View {
  @Environment(Finder.self) private var finder
  let photo: String?
  var side: CGFloat = 300
  @State private var image: UIImage?
  private static let kept: NSCache<NSString, UIImage> = {
    let c = NSCache<NSString, UIImage>()
    c.countLimit = 400
    return c
  }()
  private var key: String { "\(photo ?? "") \(side)" }
  var body: some View {
    Color.sel.overlay { if let image { Image(uiImage: image).resizable().scaledToFill() } }.clipped().accessibilityHidden(true)
      .task(id: key) {
        image = Self.kept.object(forKey: key as NSString)
        guard image == nil, let photo else { return }
        for await sharper in finder.photos.picture(photo, side: side) {
          image = sharper
          Self.kept.setObject(sharper, forKey: key as NSString)
        }
      }
  }
}

extension Double {
  var clock: String {
    let s = Int(rounded())
    return String(format: "%d:%02d", s / 60, s % 60)
  }
}
extension Clip {
  var short: String {
    at.formatted(
      Calendar.current.isDate(at, equalTo: .now, toGranularity: .year)
        ? .dateTime.month(.abbreviated).day() : .dateTime.month(.abbreviated).day().year())
  }
  var month: String { at.formatted(.dateTime.month(.wide).year()) }
}
extension Trick {
  var url: URL? { URL(string: link).flatMap { ["http", "https"].contains($0.scheme) ? $0 : nil } }
}
