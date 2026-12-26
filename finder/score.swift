// Says how much a picture looks like a diabolo video, from 0 to 1. The Mac's finder and the iPhone app both use it.
import Foundation
import Vision

struct Model: Decodable, Sendable {
  let mean: [Float], weights: [Float], bias: Float

  func score(_ picture: VNImageRequestHandler) -> Float? {
    let r = VNGenerateImageFeaturePrintRequest()
    r.revision = VNGenerateImageFeaturePrintRequestRevision2 // The model was trained on this one.
    try? picture.perform([r])
    guard let p = r.results?.first as? VNFeaturePrintObservation, p.elementCount == mean.count else { return nil }
    let x = p.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    let size = x.reduce(0) { $0 + $1 * $1 }.squareRoot()
    guard size > 0 else { return nil }
    var s = bias
    for i in x.indices { s += weights[i] * (x[i] / size - mean[i]) }
    return 1 / (1 + exp(-s))
  }
}
