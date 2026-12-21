// Lifts the subject out of a photo with macOS Vision, the same engine behind "Copy Subject" in Photos.
//
//   lift <input image> <output folder> [single]
//
// Writes upright.png (the photo, rotated as it was shot) and, when there is a clear subject,
// cutout.png (the same size, transparent around the subject). Prints one line of JSON.
// With "single", the photo is a crop from a crowded one, so anything cut off by the frame is a neighbour.
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

struct Report: Encodable {
  var width: Int
  var height: Int
  /// A clear subject was found and cutout.png was written.
  var lifted = false
  /// How much of each side of the frame the subject runs into, 0 to 1: top, right, bottom, left.
  var edges = [0.0, 0.0, 0.0, 0.0]
}

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(1)
}

guard CommandLine.arguments.count >= 3 else { fail("usage: lift <input> <output folder> [single]") }
let input = URL(fileURLWithPath: CommandLine.arguments[1])
let folder = URL(fileURLWithPath: CommandLine.arguments[2])
let single = CommandLine.arguments.dropFirst(3).first == "single"
let maxSide = 2400

// ImageIO reads HEIC from iPhones as well as the usual formats, and applies the camera's rotation.
guard let source = CGImageSourceCreateWithURL(input as CFURL, nil),
  let photo = CGImageSourceCreateThumbnailAtIndex(source, 0, [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: maxSide,
  ] as CFDictionary)
else { fail("unreadable image") }

let context = CIContext()
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

func write(_ image: CIImage, _ name: String) {
  do { try context.writePNGRepresentation(of: image, to: folder.appendingPathComponent(name), format: .RGBA8, colorSpace: sRGB) }
  catch { fail("could not write \(name)") }
}

/// Vision labels each separate object in a small mask. Keeps the main one and anything else that
/// clearly belongs (the other shoe), and drops specks and slivers of neighbours cut off by the frame.
func pickInstances(_ labels: CVPixelBuffer) -> (keep: IndexSet, covered: Double, edges: [Double]) {
  CVPixelBufferLockBaseAddress(labels, .readOnly)
  defer { CVPixelBufferUnlockBaseAddress(labels, .readOnly) }
  let width = CVPixelBufferGetWidth(labels), height = CVPixelBufferGetHeight(labels)
  let stride = CVPixelBufferGetBytesPerRow(labels)
  let pixels = CVPixelBufferGetBaseAddress(labels)!.assumingMemoryBound(to: UInt8.self)

  var area = [Int](repeating: 0, count: 256)
  var sides = [[Int]](repeating: [0, 0, 0, 0], count: 256)
  for y in 0..<height {
    for x in 0..<width {
      let label = Int(pixels[y * stride + x])
      guard label > 0 else { continue }
      area[label] += 1
      if y == 0 { sides[label][0] += 1 }
      if x == width - 1 { sides[label][1] += 1 }
      if y == height - 1 { sides[label][2] += 1 }
      if x == 0 { sides[label][3] += 1 }
    }
  }
  let largest = area.max() ?? 0
  guard largest > 0 else { return (IndexSet(), 0, [0, 0, 0, 0]) }
  let keep = (1..<256).filter { label in
    let cutOff = sides[label].contains { $0 > 0 }
    guard area[label] > 0, area[label] < largest else { return area[label] == largest }
    let share = Double(area[label]) / Double(largest)
    return cutOff ? !single && share >= 0.3 : share >= (single ? 0.25 : 0.05)
  }
  let lengths = [width, height, width, height]
  let edges = (0..<4).map { side in Double(keep.reduce(0) { $0 + sides[$1][side] }) / Double(lengths[side]) }
  return (IndexSet(keep), Double(keep.reduce(0) { $0 + area[$1] }) / Double(width * height), edges)
}

var report = Report(width: photo.width, height: photo.height)
write(CIImage(cgImage: photo), "upright.png")

let handler = VNImageRequestHandler(cgImage: photo)
let request = VNGenerateForegroundInstanceMaskRequest()
try? handler.perform([request])

if let found = request.results?.first, !found.allInstances.isEmpty {
  let (keep, covered, edges) = pickInstances(found.instanceMask)
  // Nearly nothing or nearly everything means Vision didn't find a subject worth lifting.
  if covered > 0.01, covered < 0.93,
    let cutout = try? found.generateMaskedImage(ofInstances: keep, from: handler, croppedToInstancesExtent: false)
  {
    report.lifted = true
    report.edges = edges
    write(CIImage(cvPixelBuffer: cutout), "cutout.png")
  }
}

print(String(data: try! JSONEncoder().encode(report), encoding: .utf8)!)
