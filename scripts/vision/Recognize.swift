import Foundation
import ImageIO
import Vision

// One invocation per crop. Neither the picture nor the text needs a temporary file.
let data = FileHandle.standardInput.readDataToEndOfFile()
guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let type = CGImageSourceGetType(source) as String?,
      ["public.jpeg", "public.png"].contains(type),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int,
      (1...4096).contains(width), (1...4096).contains(height) else {
    exit(2)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
request.recognitionLanguages = ["zh-Hans", "en-US"]

do {
    try VNImageRequestHandler(data: data, options: [:]).perform([request])
    let lines = (request.results ?? []).compactMap {
        $0.topCandidates(1).first?.string.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    print(lines.filter { !$0.isEmpty }.joined(separator: "\n"))
} catch {
    // Keep the failure code separate from stdout and never log image content.
    exit(1)
}
