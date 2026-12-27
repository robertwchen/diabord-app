// What you are working on, and what is up next. Hold a trick to drag it, also from one list to the other.
import SwiftUI

struct TrickRow<End: View>: View {
  @Environment(Store.self) private var store
  @Environment(Way.self) private var way
  let trick: Trick
  var under: String?
  @ViewBuilder var end: End

  static func about(_ t: Trick, _ store: Store) -> String {
    if let line = t.note.split(separator: "\n").first { return String(line) }
    if let c = store.book.clips(t, .how).first { return (c.by.isEmpty ? "Taught " : "From \(c.by), ") + c.short }
    return t.link.youtube == nil ? t.type : "Tutorial"
  }
  var body: some View {
    HStack(spacing: 13) {
      Tick(trick: trick)
      Button {
        way.open(.trick(trick.id))
      } label: {
        HStack(spacing: 13) {
          Face(trick: trick).frame(width: 48, height: 64).clipShape(.rect(cornerRadius: 7))
          VStack(alignment: .leading, spacing: 2) {
            Text(store.book.name(trick)).font(.body.weight(.medium)).lineLimit(2)
            if !trick.en.isEmpty && !trick.zh.isEmpty { Text(trick.zh).font(.footnote).foregroundStyle(Color.mute).lineLimit(1) }
            Text(under ?? Self.about(trick, store)).font(.footnote).foregroundStyle(Color.mute).lineLimit(1)
          }.frame(maxWidth: .infinity, alignment: .leading)
        }.contentShape(.rect)
      }.buttonStyle(.plain)
      end
    }.foregroundStyle(Color.ink)
  }
}

/// The picture for a trick: its newest teaching video, or its tutorial.
struct Face: View {
  @Environment(Store.self) private var store
  let trick: Trick
  var body: some View {
    if let c = store.book.clips(trick, .how).first(where: { $0.photo != nil }) {
      Picture(photo: c.photo, side: 200)
    } else if let y = trick.link.youtube {
      Color.sel.overlay {
        AsyncImage(url: URL(string: "https://i.ytimg.com/vi/\(y)/mqdefault.jpg")) {
          $0.resizable().scaledToFill()
        } placeholder: {
          Color.clear
        }
      }.clipped().accessibilityHidden(true)
    } else {
      Color.side
    }
  }
}

struct Tick: View {
  @Environment(Store.self) private var store
  let trick: Trick
  var body: some View {
    let on = trick.status == .learned
    Button {
      store.move(trick.id, to: on ? .practicing : .learned)
    } label: {
      ZStack {
        Circle().stroke(on ? Color.done : Color.mute, lineWidth: 1.6)
        if on {
          Circle().fill(Color.done)
          Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.on)
        }
      }.frame(width: 23, height: 23).padding(.vertical, 12).padding(.trailing, 2).contentShape(.rect)
    }.buttonStyle(.plain).sensoryFeedback(.success, trigger: on) { _, now in now }
      .accessibilityLabel("\(store.book.name(trick)): \(on ? "learned, put back in Working on" : "mark as learned")")
  }
}

struct Star: View {
  @Environment(Store.self) private var store
  let trick: Trick
  var body: some View {
    let on = trick.status == .practicing
    Button {
      store.move(trick.id, to: on ? .none : .practicing)
    } label: {
      Image(systemName: on ? "star.fill" : "star").font(.body).foregroundStyle(on ? Color.star : Color.mute).frame(width: 40, height: 44)
        .contentShape(.rect)
    }.buttonStyle(.plain).padding(.trailing, -10).accessibilityLabel(
      "\(store.book.name(trick)): \(on ? "stop working on it" : "work on this")")
  }
}

/// The line that adds a trick to a list. Tricks that already exist come up while you type.
struct AddLine: View {
  @Environment(Store.self) private var store
  let hint: String, to: Status
  @State private var text = ""
  @State private var wrong: String?
  @FocusState private var typing: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 13) {
        Image(systemName: "plus").font(.body.weight(.medium)).foregroundStyle(Color.link).frame(width: 23).accessibilityHidden(true)
        TextField(hint, text: $text).focused($typing).submitLabel(.done).autocorrectionDisabled().onSubmit { add() }.frame(minHeight: 44)
          .onChange(of: text) { wrong = nil }
      }.contentShape(.rect).onTapGesture { typing = true }
      if typing {
        ForEach(store.book.suggestions(text, listed: true).prefix(5)) { t in
          Button {
            add(t.id)
          } label: {
            Hit(trick: t, end: t.status == .none ? t.type : t.status.name).padding(.leading, 36)
          }.buttonStyle(.plain)
        }
      }
      if let wrong { Text(wrong).font(.footnote).foregroundStyle(Color.alarm).padding(.leading, 36) }
    }
  }
  private func add(_ id: String? = nil) {
    if id == nil && text.trimmed.isEmpty { return }
    wrong = store.add(text, trick: id, to: to)
    if wrong == nil { text = "" } else { typing = true }
  }
}

struct WorkingOn: View {
  @Environment(Store.self) private var store
  @Environment(Way.self) private var way

  /// Both lists are one long list, so a trick can be dragged across the "Up next" heading.
  private enum Line: Identifiable, Hashable {
    case trick(String)
    case empty, add, heading, plan
    var id: Self { self }
    var trick: String? { if case .trick(let id) = self { id } else { nil } }
  }
  private var lines: [Line] {
    let now = store.book.list(.practicing).map { Line.trick($0.id) }
    return (now.isEmpty ? [.empty] : now) + [.add, .heading] + store.book.list(.next).map { .trick($0.id) } + [.plan]
  }

  var body: some View {
    List {
      Header(place: .practice) {
        Button {
          way.open(.settings)
        } label: {
          Image(systemName: "slider.horizontal.3").font(.title3).foregroundStyle(Color.mute).frame(width: 44, height: 44).contentShape(
            .rect)
        }.buttonStyle(.plain).padding(.trailing, -10).accessibilityLabel("Settings")
      }.bare(0, 8)
      ForEach(lines) { l in
        line(l).moveDisabled(l.trick == nil)
      }.onMove { from, to in
        var all = lines
        all.move(fromOffsets: from, toOffset: to)
        guard let h = all.firstIndex(of: .heading) else { return }
        store.arrange(practicing: all[..<h].compactMap(\.trick), next: all[h...].compactMap(\.trick))
      }
      Color.clear.frame(height: 70).bare()
    }.listStyle(.plain).scrollContentBackground(.hidden).environment(\.defaultMinListRowHeight, 1).scrollDismissesKeyboard(.interactively)
  }

  @ViewBuilder private func line(_ l: Line) -> some View {
    switch l {
    case .trick(let id):
      if let t = store.book.trick(id) {
        TrickRow(trick: t) {
          if t.status == .next { Button("Start") { store.move(id, to: .practicing) }.buttonStyle(Quiet()) } else { Star(trick: t) }
        }.bare(7, 7)
          .swipeActions(edge: .leading) { Button("Learned", systemImage: "checkmark") { store.move(id, to: .learned) }.tint(Color.done) }
          .swipeActions(edge: .trailing) {
            if t.status == .next {
              Button("Take off") { store.move(id, to: .none) }.tint(.gray)
            } else {
              Button("Up next") { store.move(id, to: .next) }.tint(Color.link)
            }
          }
      }
    case .empty:
      Text("Nothing yet. Add a trick here, or tap the star next to one in Tricks.").font(.subheadline).foregroundStyle(Color.mute).bare(
        6, 6)
    case .add: AddLine(hint: "Add a trick", to: .practicing).bare(2)
    case .heading: Heading("Up next", "\(store.book.list(.next).count)").bare(26, 6)
    case .plan: AddLine(hint: "Plan a trick for later", to: .next).bare(2)
    }
  }
}
