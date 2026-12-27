// Every trick, and the ones you have learned.
import SwiftUI

struct SearchBox: View {
  let hint: String
  @Binding var text: String
  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass").foregroundStyle(Color.mute)
      TextField(hint, text: $text).submitLabel(.search).autocorrectionDisabled().textInputAutocapitalization(.never)
      if !text.isEmpty {
        Button {
          text = ""
        } label: {
          Image(systemName: "xmark.circle.fill").foregroundStyle(Color.mute)
        }.buttonStyle(.plain).accessibilityLabel("Clear")
      }
    }.field()
  }
}

struct Tricks: View {
  @Environment(Store.self) private var store
  @Environment(Way.self) private var way
  @State private var search = ""
  @State private var type: String?

  var body: some View {
    let all = store.book.series(search, type: type)
    List {
      Header(place: .tricks).bare(0, 8)
      SearchBox(hint: "Trick, 中文, person or note", text: $search).bare(0, 10)
      Choice(options: [(nil, "All")] + types.map { ($0, $0) }, on: type) { type = $0 }.bare(0, 4)
      AddLine(hint: "Add a trick", to: .none).bare(0, 0)
      ForEach(all) { s in
        Heading(s.title, s.learned > 0 ? "\(s.learned) of \(s.of) learned" : "\(s.of)").bare(24, 2)
        ForEach(s.tricks) { t in line(t).bare() }
      }
      if all.isEmpty { Text("No tricks match.").foregroundStyle(Color.mute).bare(16) }
      Color.clear.frame(height: 70).bare()
    }.listStyle(.plain).scrollContentBackground(.hidden).environment(\.defaultMinListRowHeight, 1).scrollDismissesKeyboard(.interactively)
  }

  private func line(_ t: Trick) -> some View {
    VStack(spacing: 0) {
      HStack(spacing: 11) {
        Tick(trick: t)
        Button {
          way.open(.trick(t.id))
        } label: {
          VStack(alignment: .leading, spacing: 1) {
            Text(store.book.name(t)).lineLimit(2)
            if !t.en.isEmpty && !t.zh.isEmpty { Text(t.zh).font(.footnote).foregroundStyle(Color.mute).lineLimit(1) }
          }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 8).contentShape(.rect)
        }.buttonStyle(.plain)
        Text(t.status == .next ? "Up next" : !t.importance.isEmpty ? t.importance : t.series.isEmpty ? t.type : "").font(.footnote)
          .foregroundStyle(t.status == .next ? Color.link : Color.mute)
        Star(trick: t)
      }
      Color.line.frame(height: 1)
    }.swipeActions(edge: .trailing) {
      Button(t.status == .next ? "Take off" : "Up next") { store.move(t.id, to: t.status == .next ? .none : .next) }.tint(
        t.status == .next ? .gray : Color.link)
    }
  }
}

struct Learned: View {
  @Environment(Store.self) private var store
  var body: some View {
    let all = store.book.list(.learned), months = Dictionary(grouping: all) { String(($0.learnedOn ?? "").prefix(7)) }
    List {
      Header(place: .learned).bare(0, 4)
      ForEach(months.keys.sorted(by: >), id: \.self) { m in
        Heading(date(m + "-01")?.formatted(.dateTime.month(.wide).year()) ?? "Before", "\(months[m]!.count)").bare(16, 6)
        ForEach(months[m]!) { t in
          TrickRow(
            trick: t, under: "\(t.type), learned \(date(t.learnedOn ?? "")?.formatted(.dateTime.month(.abbreviated).day()) ?? "before")"
          ) { EmptyView() }.bare(7, 7)
        }
      }
      if all.isEmpty {
        Empty(
          title: "Nothing here yet",
          text: "Tap the circle next to a trick when you’ve learned it. It leaves your other lists and is kept here."
        ).bare()
      }
      Color.clear.frame(height: 70).bare()
    }.listStyle(.plain).scrollContentBackground(.hidden).environment(\.defaultMinListRowHeight, 1)
  }
  private func date(_ s: String) -> Date? { try? Date(s + "T12:00:00Z", strategy: .iso8601) }
}

struct Empty: View {
  let title: String, text: String
  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      Text(title).font(.title3.weight(.semibold))
      Text(text).foregroundStyle(Color.mute)
    }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 26)
  }
}
