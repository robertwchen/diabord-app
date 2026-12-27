// Look, videos, and your data.
import SwiftUI
import UniformTypeIdentifiers

struct SettingsPage: View {
  @Environment(Store.self) private var store
  @Environment(Finder.self) private var finder
  @State private var choosing = false
  @State private var offer: MacCopy?

  var body: some View {
    let s = store.book.settings
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        Text("Settings").font(.largeTitle.bold()).tracking(-0.4).padding(.bottom, 10)
        Heading("Look")
        Choice(options: [(Theme.auto, "Match my iPhone"), (.light, "Light"), (.dark, "Dark")], on: s.theme) { t in
          store.settings { $0.theme = t }
        }.padding(.vertical, 14)
        Heading("Videos").padding(.top, 16)
        line(
          "Look for new videos up to",
          "Longer ones can still be added by hand."
            + (s.earlier.map { " Anything filmed before \($0.before) can be up to \(Int(max(s.longest, $0.longest) / 60)) minutes." } ?? "")
        )
        Choice(options: [(120.0, "2 min"), (360, "6 min"), (600, "10 min")], on: s.longest) { l in
          store.settings { $0.longest = l }
          Task { await finder.look() }
        }.padding(.bottom, 14)
        line("Photos access", access)
        if finder.access != .all {
          Button(finder.access == .unknown ? "Allow access" : "Open Settings") {
            if finder.access == .unknown {
              Task { await finder.allow() }
            } else if let u = URL(string: UIApplication.openSettingsURLString) {
              UIApplication.shared.open(u)
            }
          }.buttonStyle(Quiet()).padding(.bottom, 14)
        }
        Heading("Your data").padding(.top, 16)
        line(
          "From your Mac",
          "On the Mac, run “npm run phone” in the Diabord folder and send the file here with AirDrop. For now this goes one way: what you change here doesn’t reach the Mac."
        )
        Button("Choose the file") { choosing = true }.buttonStyle(Quiet()).padding(.bottom, 14)
        line(
          "Saved on this iPhone only",
          store.disk.lastCopy.map { "Last safety copy: \($0.prefix(10))." } ?? "A safety copy is made every day you change something.")
        ShareLink(item: store.disk.dir.appending(path: "diabord.json")) { Text("Send a copy somewhere") }.buttonStyle(Quiet())
        Color.clear.frame(height: 80)
      }.padding(.horizontal, 18)
    }
    .fileImporter(isPresented: $choosing, allowedContentTypes: [UTType(filenameExtension: "diabord") ?? .json, .json]) { r in
      if case .success(let url) = r { offer = readCopy(url, store) }
    }
    .modifier(BringIn(offer: $offer))
  }
  private var access: String {
    switch finder.access {
    case .all: "Diabord can see all your videos."
    case .some: "Diabord only sees the videos you picked, so it can’t find new ones."
    case .none: "Off, so videos can’t be found or played."
    case .unknown: "Not asked yet."
    }
  }
  private func line(_ title: String, _ under: String) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      Text(title).fontWeight(.medium)
      Text(under).font(.subheadline).foregroundStyle(Color.mute)
    }.frame(maxWidth: .infinity, alignment: .leading).padding(.top, 14).padding(.bottom, 10)
  }
}
