// Every diabolo video, newest first, and the page where you say what a video shows.
import PhotosUI
import SwiftUI

struct Videos: View {
  @Environment(Store.self) private var store
  @Environment(Finder.self) private var finder
  @Environment(Way.self) private var way
  @State private var search = ""
  @State private var filter = Book.Filter.all
  @State private var chosen: Set<String>?  // Set while selecting several.
  @State private var picked: [PhotosPickerItem] = []

  var body: some View {
    let list = store.book.videos(filter, search), months = Dictionary(grouping: list, by: \.month)
    let order = list.map(\.month).reduce(into: [String]()) { if $0.last != $1 { $0.append($1) } }
    let unnamed = store.book.videos(.name).count, maybe = store.book.videos(.maybe).count, out = store.book.videos.filter(\.hidden).count
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) {
        Header(place: .videos) {
          PhotosPicker("Add", selection: $picked, maxSelectionCount: 20, matching: .videos, photoLibrary: .shared()).buttonStyle(Quiet())
        }.padding(.bottom, 8)
        if finder.access == .unknown {
          First()
        } else {
          if finder.access == .none { Trouble() }
          if let p = finder.progress {
            HStack(spacing: 10) {
              ProgressView()
              Text("Looking through Photos, \(p.done.formatted()) of \(p.of.formatted())").font(.subheadline).foregroundStyle(Color.mute)
                .monospacedDigit()
            }.padding(.bottom, 12)
          }
          SearchBox(hint: "Trick, person, note or date", text: $search).padding(.bottom, 10)
          Choice(
            options: [(.all, "All"), (.name, unnamed > 0 ? "To name \(unnamed)" : "To name"), (.how, "Taught to me"), (.me, "Me")]
              + (maybe > 0 ? [(.maybe, "Not sure \(maybe)")] : []), on: filter
          ) { filter = $0 }
          HStack {
            if filter == .maybe { Text("These might show a diabolo. Name the ones that do.").font(.footnote).foregroundStyle(Color.mute) }
            Spacer()
            Button(chosen == nil ? "Select several" : "Cancel") { chosen = chosen == nil ? [] : nil }.font(.subheadline).foregroundStyle(
              Color.link
            ).buttonStyle(.plain).frame(minHeight: 40)
          }
          if list.isEmpty { nothing }
          ForEach(order, id: \.self) { m in
            Heading(m, "\(months[m]!.count)").padding(.top, 10)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10, alignment: .top), count: 3), spacing: 16) {
              ForEach(months[m]!) { v in tile(v, among: list) }
            }.padding(.top, 12).padding(.bottom, 14)
          }
          if out > 0 && chosen == nil {
            Button("Taken out, \(out)") { way.open(.takenOut) }.font(.subheadline).foregroundStyle(Color.mute).buttonStyle(.plain).frame(
              minHeight: 44)
          }
        }
        Color.clear.frame(height: 80)
      }.padding(.horizontal, 18)
    }
    .scrollDismissesKeyboard(.interactively)
    .safeAreaInset(edge: .bottom) { if let chosen { bar(chosen, list) } }
    .onChange(of: picked) { Task { await add() } }
  }

  @ViewBuilder private var nothing: some View {
    if !search.isEmpty {
      Empty(title: "No videos match", text: "Try a trick, a person, or a date like “Oct 10”.")
    } else if filter == .name {
      Empty(title: "Everything has a name", text: "New diabolo videos show up here after you film them.")
    } else if finder.progress == nil {
      Empty(title: "Nothing here yet", text: "New diabolo videos show up here after you film them.")
    }
  }

  private func tile(_ v: Clip, among: [Clip]) -> some View {
    let t = store.book.trick(v.trick), on = chosen?.contains(v.id) == true
    return Button {
      if chosen == nil { way.open(.name([v.id], among: among.map(\.id))) } else if on { chosen?.remove(v.id) } else { chosen?.insert(v.id) }
    } label: {
      VStack(alignment: .leading, spacing: 2) {
        Picture(photo: v.photo).aspectRatio(3 / 4, contentMode: .fit).clipShape(.rect(cornerRadius: 9))
          .overlay(alignment: .bottomTrailing) {
            Text(v.seconds.clock).font(.caption2).monospacedDigit().foregroundStyle(.white).padding(.horizontal, 5).padding(.vertical, 1.5)
              .background(.black.opacity(0.6), in: .rect(cornerRadius: 4)).padding(6)
          }
          .overlay { if on { RoundedRectangle(cornerRadius: 9).stroke(Color.link, lineWidth: 4) } }
          .overlay(alignment: .topTrailing) {
            if on {
              Image(systemName: "checkmark.circle.fill").symbolRenderingMode(.palette).foregroundStyle(Color.on, Color.link).font(.title3)
                .padding(7)
            }
          }
          .padding(.bottom, 4)
        Text(t.map(store.book.name) ?? "No name yet").font(.subheadline.weight(.medium)).foregroundStyle(t == nil ? Color.mute : Color.ink)
          .lineLimit(2).multilineTextAlignment(.leading)
        Text(v.short + (v.kind == .me ? ", me" : v.by.isEmpty ? "" : ", " + v.by)).font(.caption).foregroundStyle(Color.mute).lineLimit(1)
      }.contentShape(.rect)
    }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
  }

  private func bar(_ ids: Set<String>, _ list: [Clip]) -> some View {
    HStack(spacing: 10) {
      Text(ids.isEmpty ? "Tap videos to select them" : "\(ids.count) selected").font(.subheadline.weight(.medium))
      Spacer()
      if !ids.isEmpty {
        Button("Not diabolo") {
          store.hide(Array(ids))
          chosen = nil
        }.buttonStyle(Quiet())
        Button("Name") {
          way.open(.name(list.map(\.id).filter(ids.contains), among: []))
          chosen = nil
        }.buttonStyle(Quiet())
      }
    }.padding(.horizontal, 18).padding(.vertical, 10).background(Color.bg).overlay(alignment: .top) { Color.line.frame(height: 1) }
  }

  /// Videos picked by hand come in even if they are long, or if the finder missed them.
  private func add() async {
    let ids = picked.compactMap(\.itemIdentifier)
    guard !ids.isEmpty else { return }
    picked = []
    if finder.access == .unknown { await finder.allow() }
    let all = await finder.photos.all().filter { ids.contains($0.id) }
    if all.isEmpty {
      store.problem = "Diabord isn’t allowed to see that video. Give it full access in Settings, under Privacy & Security, Photos."
      return
    }
    let mine = all.map(store.pick)
    way.open(mine.count == 1 ? .name(mine, among: mine) : .name([mine[0]], among: mine))
  }
}

/// Shown before Photos is asked for. Someone with a Mac brings in their names first, so the phone doesn't start over.
struct First: View {
  @Environment(Finder.self) private var finder
  @Environment(Way.self) private var way
  var body: some View {
    VStack(alignment: .leading, spacing: 18) {
      VStack(alignment: .leading, spacing: 6) {
        Text("Keep every trick you’re taught").font(.title2.bold())
        Text("Diabord looks for diabolo videos in Photos, and you say which trick each one shows.").foregroundStyle(Color.mute)
      }
      VStack(alignment: .leading, spacing: 6) {
        Text("Your videos stay in Photos").fontWeight(.medium)
        Text("Nothing is changed, moved or uploaded. Your iPhone asks next: choose “Allow Full Access”, so new videos can be found.").font(
          .subheadline
        ).foregroundStyle(Color.mute)
      }
      Button("Look in Photos") { Task { await finder.allow() } }.buttonStyle(Big())
      Button("I already use Diabord on a Mac") { way.open(.settings) }.buttonStyle(Big(main: false))
    }.padding(.top, 18)
  }
}
struct Trouble: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Text("Photos access is off, so videos can’t be found or played.").font(.subheadline)
      Button("Open Settings") { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }.buttonStyle(
        Quiet())
    }.frame(maxWidth: .infinity, alignment: .leading).padding(14).background(Color.side, in: .rect(cornerRadius: 12)).padding(.bottom, 14)
  }
}

/// Says what one or several videos show: which trick, who taught it, and whether it's you.
struct NamePage: View {
  @Environment(Store.self) private var store
  @Environment(Way.self) private var way
  let ids: [String], among: [String]
  @State private var d = Draft()
  @State private var from = Draft()
  @State private var focus: Box?
  @FocusState private var box: Box?
  private enum Box { case trick, by, note }

  var body: some View {
    let clips = ids.compactMap(store.book.video), one = clips.count == 1 ? clips[0] : nil, at = one.flatMap { among.firstIndex(of: $0.id) }
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        if let one {
          Player(clip: one, loop: true).frame(maxHeight: box == nil ? 400 : 190)
          Text(one.at.formatted(.dateTime.weekday(.wide).month(.wide).day().hour().minute())).font(.footnote).foregroundStyle(Color.mute)
        } else {
          ScrollView(.horizontal) {
            HStack(spacing: 8) {
              ForEach(clips) { Picture(photo: $0.photo).frame(width: 84, height: 112).clipShape(.rect(cornerRadius: 8)) }
            }
          }.scrollIndicators(.hidden)
        }
        VStack(spacing: 8) {
          TextField(
            one == nil ? "Which trick are they?" : "Which trick is this?",
            text: Binding {
              d.en
            } set: {
              if $0 != d.en {
                d.en = $0
                d.trick = nil
              }
            }
          ).font(.title2.weight(.semibold)).focused($box, equals: .trick).autocorrectionDisabled().submitLabel(.done)
          (box == .trick ? Color.link : Color.line).frame(height: 1)
        }
        let hits = box == .trick && d.trick == nil ? store.book.suggestions(d.en).prefix(5) : []
        if !hits.isEmpty {
          VStack(spacing: 0) {
            ForEach(hits) { t in
              Button {
                d.trick = t.id
                d.en = store.book.name(t)
                d.type = nil
                box = nil
              } label: {
                Hit(trick: t, end: t.type)
              }.buttonStyle(.plain)
            }
          }
        } else if !quick.isEmpty {
          Chips(items: quick.map { ($0.id, store.book.name($0)) }) { id in
            d.trick = id
            d.en = store.book.trick(id).map(store.book.name) ?? ""
            d.type = nil
          }
        }
        VStack(alignment: .leading, spacing: 5) {
          Choice(options: types.map { ($0, $0) }, on: store.type(d)) { d.type = $0 }
          if let t = store.book.known(d), store.type(d) != t.type {
            Text("Changes the type for the whole trick").font(.footnote).foregroundStyle(Color.mute)
          }
        }
        TextField("Who taught you? (optional)", text: $d.by).focused($box, equals: .by).autocorrectionDisabled().submitLabel(.done).field()
        let who = box == .by ? store.book.people(d.by).prefix(6) : []
        if !who.isEmpty {
          Chips(items: who.map { ($0, $0) }) {
            d.by = $0
            box = nil
          }
        }
        if one != nil { TextField("Comment (optional)", text: $d.note, axis: .vertical).focused($box, equals: .note).field() }
      }.padding(.horizontal, 18).padding(.bottom, 20).animation(.snappy(duration: 0.22), value: box)
    }
    .scrollDismissesKeyboard(.interactively)
    .safeAreaInset(edge: .bottom) {
      HStack(spacing: 10) {
        let me = one?.kind == .me
        Button(Kind.how.name) { save(.how) }.buttonStyle(Big(main: !me))
        Button(Kind.me.name) { save(.me) }.buttonStyle(Big(main: me))
      }.padding(.horizontal, 18).padding(.vertical, 10).background(Color.bg)
    }
    .toolbar {
      if let one, let at {
        ToolbarItemGroup(placement: .topBarTrailing) {
          if among.count > 1 {
            Button("Previous", systemImage: "chevron.up") { go(at - 1) }.disabled(at == 0)
            Button("Next", systemImage: "chevron.down") { go(at + 1) }.disabled(at == among.count - 1)
          }
          Menu("More", systemImage: "ellipsis") {
            if let t = store.book.trick(one.trick) {
              Button("Open this trick") { way.open(.trick(t.id)) }
              Button("Remove the name") {
                store.clear(ids)
                fill()
              }
            }
            Button("Not a diabolo video", role: .destructive) {
              store.hide(ids)
              onward(all: one.trick != nil)
            }
          }
        }
      }
    }
    .navigationTitle(one == nil ? "\(clips.count) videos" : at.map { among.count > 1 ? "\($0 + 1) of \(among.count)" : "" } ?? "")
    .toolbar(.hidden, for: .tabBar)
    .id(ids).onAppear(perform: fill)
  }

  /// The trick used last, then what you are working on.
  private var quick: [Trick] {
    ([store.book.trick(store.last.trick)].compactMap { $0 } + store.book.list(.practicing)).reduce(into: [Trick]()) { l, t in
      if t.id != d.trick && !l.contains(where: { $0.id == t.id }) { l.append(t) }
    }
  }
  private func fill() {
    guard ids.count == 1, let v = store.book.video(ids[0]) else { return }
    d = store.book.draft(v)
    if v.trick == nil { d.by = store.last.by }  // Often the same person as the one before.
    from = d
  }
  private func save(_ kind: Kind) {
    if ids.count > 1 && d.en.trimmed.isEmpty {
      box = .trick
      return
    }
    var d = d
    // The name carried over was only a suggestion.
    if kind == .me && d.by == from.by && ids.count == 1 && store.book.video(ids[0])?.trick == nil { d.by = "" }
    let named = ids.count == 1 && store.book.video(ids[0])?.trick != nil, by = d.by.trimmed.isEmpty ? store.last.by : d.by.trimmed
    box = nil
    store.name(ids, d, kind)
    store.last.by = by
    if ids.count > 1 { way.back() } else { onward(all: named, stay: named) }
  }
  private func go(_ n: Int) { if among.indices.contains(n) { way.instead(.name([among[n]], among: among)) } }
  /// On to the next video that has no name yet, or back to the list.
  private func onward(all: Bool, stay: Bool = false) {
    if stay { return way.back() }
    let rest = among.drop { $0 != ids.first }.dropFirst()
    if let next = rest.first(where: { id in store.book.video(id).map { !$0.hidden && (all || $0.trick == nil) } ?? false }) {
      way.instead(.name([next], among: among))
    } else {
      way.back()
    }
  }
}

/// Videos you took out. A tap brings one back.
struct TakenOut: View {
  @Environment(Store.self) private var store
  var body: some View {
    let list = store.book.videos.filter(\.hidden).sorted { $0.at > $1.at }
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        Text("Still in Photos, only left out of Diabord. Tap one to bring it back.").font(.subheadline).foregroundStyle(Color.mute)
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 4), spacing: 6) {
          ForEach(list) { v in
            Button {
              store.hide([v.id], false)
            } label: {
              Picture(photo: v.photo).aspectRatio(3 / 4, contentMode: .fit).clipShape(.rect(cornerRadius: 7))
            }.buttonStyle(.plain).accessibilityLabel("Bring back the video from \(v.short)")
          }
        }
      }.padding(18)
    }.navigationTitle("Taken out")
  }
}
