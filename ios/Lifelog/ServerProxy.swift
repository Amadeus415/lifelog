import CryptoKit
import Foundation
import WebKit

/// Serves the web app to the web view from lifelog://app, fetching everything from the real server.
///
/// What it fetches is kept on the phone. Photos and scripts never change under the same name, so the
/// kept copy is used first. Everything else is fetched fresh, and the kept copy stands in, marked
/// X-Lifelog-Offline, when the server can't be reached.
@MainActor
final class ServerProxy: NSObject, WKURLSchemeHandler {
    nonisolated static let scheme = "lifelog"
    static let home = URL(string: "lifelog://app/")!

    /// How long a page waits for the server before it shows the kept copy.
    private static let patience: Duration = .seconds(2.5)
    /// Once the server hasn't answered, kept copies are used straight away for this long.
    private static let breather: TimeInterval = 5
    /// Regular LAN requests and photo uploads shouldn't hang for minutes when away from home Wi-Fi.
    private static let defaultTimeout: TimeInterval = 15
    /// Claude streaming and remote Google Photos fetches legitimately take longer.
    private static let longTimeout: TimeInterval = 180

    private let server: URL
    private let copies: CopyStore
    private var session: URLSession!
    private var jobs: [Int: Job] = [:]
    private var unreachableUntil = Date.distantPast

    private final class Job {
        let page: WKURLSchemeTask
        let network: URLSessionDataTask
        /// Where to keep the answer, for requests worth keeping.
        let key: String?
        var response: HTTPURLResponse?
        var body = Data()
        var timer: Task<Void, Never>?

        init(page: WKURLSchemeTask, network: URLSessionDataTask, key: String?) {
            self.page = page
            self.network = network
            self.key = key
        }
    }

    init(server: URL, copies: CopyStore) {
        self.server = server
        self.copies = copies
        super.init()
        let settings = URLSessionConfiguration.default
        settings.urlCache = nil
        settings.httpCookieStorage = nil
        settings.waitsForConnectivity = false
        settings.timeoutIntervalForRequest = Self.defaultTimeout
        session = URLSession(configuration: settings, delegate: self, delegateQueue: .main)
    }

    /// Forces the next request to try the server straight away, e.g. on pull-to-refresh.
    func resetReachability() {
        unreachableUntil = .distantPast
    }

    /// Breaks the session's hold on this object.
    func close() {
        for job in jobs.values {
            job.timer?.cancel()
        }
        jobs.removeAll()
        session.invalidateAndCancel()
    }

    // MARK: From the page

    func webView(_ webView: WKWebView, start page: WKURLSchemeTask) {
        guard let url = page.request.url, let target = target(for: url) else {
            page.didFailWithError(URLError(.badURL))
            return
        }
        let key = page.request.httpMethod == "GET" ? Self.key(for: url) : nil
        let copy = key.flatMap(copies.read)

        if let copy, Self.neverChanges(url) || Date.now < unreachableUntil {
            answer(page, with: copy, offline: !Self.neverChanges(url))
            return
        }

        var request = page.request
        request.url = target
        request.timeoutInterval = Self.needsLongTimeout(url) ? Self.longTimeout : Self.defaultTimeout
        // The server only takes changes from its own address. Requests from here aren't another website's.
        request.setValue(nil, forHTTPHeaderField: "Origin")
        request.setValue(nil, forHTTPHeaderField: "Referer")
        let network = session.dataTask(with: request)
        let job = Job(page: page, network: network, key: key)
        jobs[network.taskIdentifier] = job
        if copy != nil {
            job.timer = Task { [weak self] in
                try? await Task.sleep(for: Self.patience)
                guard !Task.isCancelled else { return }
                self?.fail(network, with: URLError(.timedOut))
            }
        }
        network.resume()
    }

    func webView(_ webView: WKWebView, stop page: WKURLSchemeTask) {
        guard let job = jobs.values.first(where: { $0.page === page }) else { return }
        forget(job)
    }

    // MARK: Answering

    private func answer(_ page: WKURLSchemeTask, with copy: CopyStore.Copy, offline: Bool) {
        var headers = copy.headers
        if offline { headers["X-Lifelog-Offline"] = "1" }
        let etag = headers.first { $0.key.lowercased() == "etag" }?.value
        let unchanged = etag != nil && page.request.value(forHTTPHeaderField: "If-None-Match") == etag
        let response = HTTPURLResponse(url: page.request.url!, statusCode: unchanged ? 304 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        page.didReceive(response)
        page.didReceive(unchanged ? Data() : copy.body)
        page.didFinish()
    }

    private func fail(_ network: URLSessionTask, with error: Error) {
        guard let job = jobs[network.taskIdentifier] else { return }
        forget(job)
        unreachableUntil = .now + Self.breather
        // Part of an answer has already gone out: too late for the copy.
        if job.response == nil, let copy = job.key.flatMap(copies.read) {
            answer(job.page, with: copy, offline: true)
        } else {
            job.page.didFailWithError(error)
        }
    }

    private func forget(_ job: Job) {
        jobs[job.network.taskIdentifier] = nil
        job.timer?.cancel()
        job.network.cancel()
    }

    // MARK: Addresses

    private func target(for url: URL) -> URL? {
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        parts?.scheme = server.scheme
        parts?.host = server.host()
        parts?.port = server.port
        return parts?.url
    }

    /// A new version of either gets a new name.
    private static func neverChanges(_ url: URL) -> Bool {
        url.path.hasPrefix("/uploads/") || url.path.hasPrefix("/assets/")
    }

    private static func needsLongTimeout(_ url: URL) -> Bool {
        url.path == "/api/v1/ask" || url.path.hasPrefix("/api/v1/integrations/google-photos/")
    }

    private static func key(for url: URL) -> String? {
        if url.path.hasPrefix("/api/") { return url.path + "?" + (url.query ?? "") }
        // Every screen is the same page; the address only tells it what to show.
        return url.pathExtension.isEmpty ? "/" : url.path
    }
}

// MARK: From the server. The session calls back on the main queue.

extension ServerProxy: URLSessionDataDelegate {
    nonisolated func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                                completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        MainActor.assumeIsolated {
            guard let job = jobs[dataTask.taskIdentifier], let response = response as? HTTPURLResponse else {
                completionHandler(.cancel)
                return
            }
            job.timer?.cancel()
            unreachableUntil = .distantPast
            // URLSession has already unpacked the body, so its packed size and format no longer apply.
            var headers = response.allHeaderFields as? [String: String] ?? [:]
            for name in headers.keys where ["content-encoding", "content-length", "transfer-encoding"].contains(name.lowercased()) {
                headers[name] = nil
            }
            let clean = HTTPURLResponse(url: job.page.request.url!, statusCode: response.statusCode, httpVersion: "HTTP/1.1", headerFields: headers)!
            job.response = clean
            job.page.didReceive(clean)
            completionHandler(.allow)
        }
    }

    nonisolated func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        MainActor.assumeIsolated {
            guard let job = jobs[dataTask.taskIdentifier] else { return }
            job.page.didReceive(data)
            if job.key != nil { job.body.append(data) }
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        MainActor.assumeIsolated {
            if let error { return fail(task, with: error) }
            guard let job = jobs[task.taskIdentifier] else { return }
            forget(job)
            job.page.didFinish()
            if let key = job.key, let response = job.response, response.statusCode == 200 {
                copies.write(.init(headers: response.allHeaderFields as? [String: String] ?? [:], body: job.body), for: key)
            }
        }
    }
}

/// Copies of what the server sent, one file each. The oldest go when there are too many.
struct CopyStore {
    struct Copy: Codable {
        let headers: [String: String]
        let body: Data
    }

    static let limit = 1_000_000_000

    let folder: URL

    /// Each server gets its own folder.
    init(server: URL, in parent: URL = .applicationSupportDirectory) {
        folder = parent.appending(path: "Copies/\(Self.name(for: server.absoluteString))", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // It can all be fetched again, so it has no place in iCloud backups.
        var excluded = URLResourceValues()
        excluded.isExcludedFromBackup = true
        var target = folder
        try? target.setResourceValues(excluded)
    }

    func read(_ key: String) -> Copy? {
        guard let data = try? Data(contentsOf: file(for: key)) else { return nil }
        return try? PropertyListDecoder().decode(Copy.self, from: data)
    }

    func write(_ copy: Copy, for key: String) {
        let file = file(for: key)
        Task.detached(priority: .utility) {
            let encoder = PropertyListEncoder()
            encoder.outputFormat = .binary
            try? encoder.encode(copy).write(to: file, options: .atomic)
        }
    }

    /// Makes room, oldest first.
    func trim() {
        let folder = folder
        Task.detached(priority: .background) {
            let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey]
            let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: Array(keys))) ?? []
            let sized = files.compactMap { file -> (URL, Int, Date)? in
                guard let values = try? file.resourceValues(forKeys: keys) else { return nil }
                return (file, values.fileSize ?? 0, values.contentModificationDate ?? .distantPast)
            }
            var total = sized.reduce(0) { $0 + $1.1 }
            for (file, size, _) in sized.sorted(by: { $0.2 < $1.2 }) where total > Self.limit {
                try? FileManager.default.removeItem(at: file)
                total -= size
            }
        }
    }

    private func file(for key: String) -> URL { folder.appending(path: Self.name(for: key)) }

    private static func name(for key: String) -> String {
        SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
