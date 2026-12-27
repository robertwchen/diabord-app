// What Diabord knows: tricks, videos and settings. Videos stay in Photos: only their IDs, dates and sizes are kept here.
import Foundation

enum Status: String, Codable, CaseIterable {
  case none = ""
  case next, practicing, learned  // From not started to done.
  var name: String {
    switch self {
    case .none: "Not started"
    case .next: "Up next"
    case .practicing: "Working on"
    case .learned: "Learned"
    }
  }
}
enum Kind: String, Codable {
  case how, me
  var name: String { self == .how ? "Taught to me" : "Me" }
}
enum Theme: String, Codable, CaseIterable { case auto, light, dark }
let types = ["1D", "2D", "3D", "Vertax"]

struct Trick: Codable, Identifiable, Hashable {
  var id: String, en = "", zh = "", type = "2D", series = "", importance = ""
  var status = Status.none, learnedOn: String?, movedAt = ""
  var place: Double?  // Where it is in Working on or Up next, lowest first.
  var note = "", link = ""
  var own = true  // false: it came with the trick roadmap.
  var added = false  // Put in Tricks by hand, not made by naming a video.
  var mac: Bool?  // It is on the Mac too.
  var changed: Date?  // When you last changed it on this iPhone.

  static func newID() -> String { "p-" + UUID().uuidString }
}

/// A diabolo video. It has no trick until it is named.
struct Clip: Codable, Identifiable, Hashable {
  var id: String
  var photo: String?  // Its ID in this iPhone's Photos, once found there.
  var day: String, at: Date, seconds: Double, width: Int, height: Int
  var sure = true  // false: the finder was not certain.
  var hidden = false, trick: String?, kind: Kind?, by = "", note = ""
  var mac: Bool?, changed: Date?
}

struct Settings: Codable, Hashable {
  struct Earlier: Codable, Hashable { var before: String, longest: Double }
  var theme = Theme.auto
  var longest = 120.0  // Seconds. The longest new video to look at.
  var earlier: Earlier?  // Another limit for videos filmed before a day.
}

/// All of it, as it is in the file.
struct Book: Codable, Equatable {
  var format = 1, tricks: [Trick] = [], videos: [Clip] = [], settings = Settings()
  var gone: [String: Date] = [:]  // Tricks deleted on this iPhone, so a copy from the Mac doesn't bring them back.
  var lookFrom: Date?  // Older videos were already looked at on the Mac.
}

/// A video in Photos.
struct Found: Hashable, Sendable { let id: String, at: Date, seconds: Double, width: Int, height: Int }

/// What is filled in for one or several videos before it is saved.
struct Draft: Equatable { var trick: String?, en = "", type: String?, by = "", note = "" }

func day(_ d: Date) -> String {
  let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: d)
  return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
}
