// One trick: how it's done, your own tries, notes and tutorial.
import SwiftUI

struct TrickPage: View {
  @Environment(Store.self) private var store
  @Environment(Way.self) private var way
  @Environment(\.openURL) private var openURL
  let id: String
  @State private var kind: Kind?
  @State private var shown: String?
  @State private var merging = false
  @State private var deleting = false

  var body: some View {
    if let t = store.book.trick(id) {
      page(t)
    } else {
      Empty(title: "This trick is gone", text: "It was deleted or merged into another one.").padding(18).frame(
        maxHeight: .infinity, alignment: .top)
    }
  }
  private func typed(_ key: WritableKeyPath<Trick, String>) -> Binding<String> {
    Binding {
      store.book.trick(id)?[keyPath: key] ?? ""
    } set: { new in
      store.edit(id, typing: true) { $0[keyPath: key] = new }
    }
  }

  private func page(_ t: Trick) -> some View {
    let how = store.book.clips(t, .how), me = store.book.clips(t, .me), on = kind ?? (how.isEmpty && !me.isEmpty ? .me : .how)
    let list = on == .how ? how : me, clip = list.first { $0.id == shown } ?? list.first
    let facts = [t.series, t.importance.isEmpty ? "" : "importance \(t.importance)", t.learnedOn.map { "learned \($0)" } ?? ""].filter {
      !$0.isEmpty
    }.joined(separator: ", ")
    return ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        VStack(alignment: .leading, spacing: 3) {
          TextField(store.book.name(t), text: typed(\.en), axis: .vertical).font(.title.bold()).autocorrectionDisabled()
          TextField("中文", text: typed(\.zh)).foregroundStyle(Color.mute).autocorrectionDisabled()
          if !facts.isEmpty { Text(facts).font(.footnote).foregroundStyle(Color.mute) }
        }
        if !how.isEmpty && !me.isEmpty {
          Choice(options: [(Kind.how, "Taught to me \(how.count)"), (.me, "Me \(me.count)")], on: on) {
            kind = $0
            shown = nil
          }
        }
        if let clip {
          VStack(alignment: .leading, spacing: 8) {
            Player(clip: clip).id(clip.id).frame(maxHeight: 460)
            HStack {
              Text((on == .me ? "Me, " : "Taught to me, ") + clip.short + (clip.by.isEmpty ? "" : ", from \(clip.by)")).foregroundStyle(
                Color.mute)
              Spacer()
              Button("Edit") { way.open(.name([clip.id], among: [clip.id])) }.foregroundStyle(Color.link).buttonStyle(.plain).frame(
                minHeight: 30)
            }.font(.subheadline)
            if !clip.note.isEmpty { Text(clip.note) }
            if list.count > 1 {
              ScrollView(.horizontal) {
                HStack(spacing: 8) {
                  ForEach(list) { v in
                    Button {
                      shown = v.id
                    } label: {
                      Picture(photo: v.photo, side: 200).frame(width: 54, height: 72).clipShape(.rect(cornerRadius: 8)).overlay {
                        if v.id == clip.id { RoundedRectangle(cornerRadius: 8).stroke(Color.link, lineWidth: 3) }
                      }
                    }.buttonStyle(.plain).accessibilityLabel("Video from \(v.short)")
                  }
                }.padding(2)
              }.scrollIndicators(.hidden)
            }
          }
        }
        if let y = t.link.youtube, let url = t.url { tutorial(y, url) }
        TextField("Notes", text: typed(\.note), axis: .vertical).lineLimit(3...).field()
        VStack(alignment: .leading, spacing: 10) {
          Choice(options: Status.allCases.map { ($0, $0.name) }, on: t.status) { store.move(id, to: $0) }
          Choice(options: types.map { ($0, $0) }, on: t.type) { new in store.edit(id) { $0.type = new } }
        }
        HStack {
          TextField("Add a tutorial link", text: typed(\.link)).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(
            .URL
          ).foregroundStyle(Color.mute)
          if let url = t.url, t.link.youtube == nil { Link("Open", destination: url) }
        }.field()
        VStack(alignment: .leading, spacing: 4) {
          Button("Same as another trick…") { merging = true }.frame(minHeight: 40)
          if how.isEmpty && me.isEmpty { Button("Delete trick") { deleting = true }.foregroundStyle(Color.alarm).frame(minHeight: 40) }
        }.font(.subheadline).foregroundStyle(Color.mute).buttonStyle(.plain)
        Color.clear.frame(height: 60)
      }.padding(.horizontal, 18)
    }
    .scrollDismissesKeyboard(.interactively).defaultScrollAnchor(.top)
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button(t.status == .practicing ? "Stop working on it" : "Work on this", systemImage: t.status == .practicing ? "star.fill" : "star")
        { store.move(id, to: t.status == .practicing ? .none : .practicing) }.tint(t.status == .practicing ? Color.star : Color.mute)
      }
    }
    .confirmationDialog("Delete \(store.book.name(t))?", isPresented: $deleting, titleVisibility: .visible) {
      Button("Delete trick", role: .destructive) {
        way.back()
        store.delete(id)
      }
    }
    .sheet(isPresented: $merging) { Merge(id: id) }
  }

  private func tutorial(_ y: String, _ url: URL) -> some View {
    Button {
      openURL(url)
    } label: {
      Color.sel.aspectRatio(16 / 9, contentMode: .fit).overlay {
        AsyncImage(url: URL(string: "https://i.ytimg.com/vi/\(y)/hqdefault.jpg")) {
          $0.resizable().scaledToFill()
        } placeholder: {
          Color.clear
        }
      }
      .overlay {
        Label("Tutorial on YouTube", systemImage: "play.fill").font(.subheadline.weight(.medium)).foregroundStyle(.white).padding(13)
          .background(.black.opacity(0.6), in: .capsule)
      }.clipShape(.rect(cornerRadius: 14)).contentShape(.rect)
    }.buttonStyle(.plain)
  }
}

/// Picks the trick this one is the same as. Its videos and notes move there.
struct Merge: View {
  @Environment(Store.self) private var store
  @Environment(Way.self) private var way
  @Environment(\.dismiss) private var dismiss
  let id: String
  @State private var search = ""
  @FocusState private var typing: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text("Which trick is it the same as?").font(.title3.bold())
      SearchBox(hint: "Trick or 中文", text: $search).focused($typing)
      ForEach(store.book.suggestions(search, except: id, listed: true).prefix(5)) { t in
        Button {
          dismiss()
          way.instead(.trick(t.id))
          store.merge(id, into: t.id)
        } label: {
          Hit(trick: t)
        }.buttonStyle(.plain)
      }
      Text("Its videos and notes move there, and this one goes away. You can undo it.").font(.footnote).foregroundStyle(Color.mute)
      Spacer()
    }.padding(20).presentationDetents([.medium, .large]).background(Color.bg).foregroundStyle(Color.ink).onAppear { typing = true }
  }
}
