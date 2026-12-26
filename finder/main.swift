// Scores pictures on this Mac (score.swift).
// Usage: finder model.json < list of picture files, one per line. Prints one score from 0 to 1 per line, or "-" if unreadable.
import Foundation
import Vision

let model = try JSONDecoder().decode(Model.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
while let f = readLine() { autoreleasepool { print(model.score(VNImageRequestHandler(url: URL(fileURLWithPath: f))).map { String(format: "%.3f", $0) } ?? "-") } }
