import Foundation
import CoreImage
import Vision
import ImageIO
import CryptoKit
import UniformTypeIdentifiers

// 二维码运算全部在独立进程中完成；剪贴板交由宿主能力代办。
private final class QRPlugin {
    private let context = CIContext(options: [.useSoftwareRenderer: true])
    private let storage = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent(".halo/storage/com.imhuso.halo.qr-code/generated", isDirectory: true)
    private var nextHostID = -1
    private var pendingCopies: [Int: Int] = [:]

    func run() {
        while let line = readLine() {
            autoreleasepool {
                guard let data = line.data(using: .utf8),
                      let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                      let id = request["id"] as? Int else { return }
                guard let method = request["method"] as? String else {
                    if let originalID = pendingCopies.removeValue(forKey: id) {
                        let result = request["result"] as? [String: Any]
                        let ok = result?["ok"] as? Bool == true && request["error"] == nil
                        respond(originalID, result: ["toast": ["style": ok ? "success" : "error",
                            "message": ok ? "已复制二维码图片" : "复制失败，请检查插件的剪贴板权限"]])
                    }
                    return
                }
                let params = request["params"] as? [String: Any] ?? [:]
                do {
                    switch method {
                    case "query":
                        if let image = params["image"] as? [String: Any], let path = image["path"] as? String {
                            respond(id, result: ["items": try decode(path)])
                        } else {
                            let text = (params["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                            respond(id, result: ["items": text.isEmpty ? [hint("输入内容生成二维码，或粘贴图片进行识别")] : generationItems(text)])
                        }
                    case "selection":
                        respond(id, result: ["items": generationItems(content(params["text"] as? String ?? ""))])
                    case "generate":
                        respond(id, result: ["items": try generate(params["text"] as? String ?? "")])
                    case "copyImage":
                        guard let name = params["name"] as? String,
                              name.range(of: "^[a-f0-9]{64}\\.png$", options: .regularExpression) != nil else {
                            throw Failure.message("二维码文件无效，请重新生成")
                        }
                        let hostID = nextHostID
                        nextHostID -= 1
                        pendingCopies[hostID] = id
                        write(["jsonrpc": "2.0", "id": hostID, "method": "halo.clipboard.writeImage",
                               "params": ["file": "generated/\(name)"]])
                    default: respond(id, result: ["items": []])
                    }
                } catch {
                    respond(id, result: ["items": [hint((error as? Failure)?.message ?? "图片无法识别，请换一张清晰的二维码图片")]])
                }
            }
        }
    }

    private func content(_ raw: String) -> String {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        for keyword in ["qr ", "qrcode ", "二维码 "] where text.lowercased().hasPrefix(keyword) {
            return String(text.dropFirst(keyword.count)).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return text
    }

    private func generationItems(_ text: String) -> [[String: Any]] {
        guard !text.isEmpty else { return [hint("输入要生成二维码的文本或网址")] }
        guard text.utf8.count <= 2000 else { return [hint("内容过长，请缩短到 2000 个 UTF-8 字节以内")] }
        return [["title": "生成二维码", "subtitle": String(text.prefix(160)), "kind": "action",
                 "action": ["type": "capability", "value": "actions.generate", "params": ["text": text]]]]
    }

    private func generate(_ text: String) throws -> [[String: Any]] {
        guard !text.isEmpty, text.utf8.count <= 2000,
              let filter = CIFilter(name: "CIQRCodeGenerator") else {
            throw Failure.message("内容为空或过长，无法生成二维码")
        }
        filter.setValue(Data(text.utf8), forKey: "inputMessage")
        filter.setValue("M", forKey: "inputCorrectionLevel")
        guard let code = filter.outputImage else { throw Failure.message("无法生成二维码，请缩短内容") }
        // 四模块白色静区保证扫码可靠；整数倍放大避免边缘插值模糊。
        let bounds = code.extent.insetBy(dx: -4, dy: -4)
        let image = code.composited(over: CIImage(color: .white).cropped(to: bounds))
            .transformed(by: CGAffineTransform(translationX: -bounds.minX, y: -bounds.minY))
            .transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        guard let cgImage = context.createCGImage(image, from: image.extent) else {
            throw Failure.message("无法生成二维码图片")
        }
        try FileManager.default.createDirectory(at: storage, withIntermediateDirectories: true)
        let hash = SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
        let name = "\(hash).png"
        let file = storage.appendingPathComponent(name)
        guard let destination = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            throw Failure.message("二维码图片保存失败")
        }
        CGImageDestinationAddImage(destination, cgImage, nil)
        guard CGImageDestinationFinalize(destination) else { throw Failure.message("二维码图片保存失败") }
        trimCache(keeping: file)
        return [
            ["title": "查看二维码", "subtitle": "打开 PNG 图片，可保存或分享", "action": ["type": "open", "value": file.path]],
            ["title": "复制二维码图片", "subtitle": String(text.prefix(160)), "kind": "copy",
             "action": ["type": "capability", "value": "actions.copy-image", "params": ["name": name]]],
        ]
    }

    private func decode(_ path: String) throws -> [[String: Any]] {
        let request = VNDetectBarcodesRequest()
        request.symbologies = [.qr]
        try VNImageRequestHandler(url: URL(fileURLWithPath: path)).perform([request])
        var seen = Set<String>()
        let messages = (request.results ?? []).compactMap(\.payloadStringValue).filter { !$0.isEmpty && seen.insert($0).inserted }
        guard !messages.isEmpty else { return [hint("未检测到二维码，请粘贴更清晰、完整的图片")] }
        return messages.enumerated().flatMap { index, text -> [[String: Any]] in
            var items: [[String: Any]] = [[
                "title": text, "subtitle": "二维码 \(index + 1) · 回车复制内容", "kind": "copy",
                "action": ["type": "copy", "value": text],
            ]]
            // 扫码只展示内容；网址必须由用户显式选择后才打开。
            if let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil {
                items.append(["title": "打开二维码网址", "subtitle": text, "kind": "navigation",
                              "action": ["type": "open", "value": text]])
            }
            return items
        }
    }

    private func trimCache(keeping file: URL) {
        let files = (try? FileManager.default.contentsOfDirectory(at: storage, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        let older = files.filter { $0 != file && $0.pathExtension == "png" }.sorted {
            ((try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast)
                > ((try? $1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast)
        }
        for url in older.dropFirst(63) { try? FileManager.default.removeItem(at: url) }
    }

    private func hint(_ title: String) -> [String: Any] { ["title": title, "kind": "hint"] }
    private func respond(_ id: Int, result: [String: Any]) { write(["jsonrpc": "2.0", "id": id, "result": result]) }
    private func write(_ object: [String: Any]) {
        guard var data = try? JSONSerialization.data(withJSONObject: object) else { return }
        data.append(0x0A)
        FileHandle.standardOutput.write(data)
    }
    private enum Failure: Error {
        case message(String)
        var message: String { switch self { case .message(let message): return message } }
    }
}

QRPlugin().run()
