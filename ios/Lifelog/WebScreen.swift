import SwiftUI
import WebKit

struct WebScreen: UIViewControllerRepresentable {
    let server: URL
    let onChangeServer: () -> Void

    func makeUIViewController(context: Context) -> WebController {
        WebController(server: server, onChangeServer: onChangeServer)
    }

    func updateUIViewController(_ controller: WebController, context: Context) {}

    static func dismantleUIViewController(_ controller: WebController, coordinator: ()) {
        controller.close()
    }
}

/// The web app, edge to edge, with what only a native app can add.
final class WebController: UIViewController {
    private let server: URL
    private let onChangeServer: () -> Void
    private let proxy: ServerProxy
    private let web: WKWebView
    private let haptics = UIImpactFeedbackGenerator(style: .light)
    private let refresher = UIRefreshControl()
    private var themeWatch: NSKeyValueObservation?
    private var refreshTimeout: Task<Void, Never>?
    private var appliedStyle: UIUserInterfaceStyle = .unspecified

    init(server: URL, onChangeServer: @escaping () -> Void) {
        self.server = server
        self.onChangeServer = onChangeServer
        let copies = CopyStore(server: server)
        copies.trim()
        proxy = ServerProxy(server: server, copies: copies)
        let settings = WKWebViewConfiguration()
        settings.setURLSchemeHandler(proxy, forURLScheme: ServerProxy.scheme)
        settings.allowsInlineMediaPlayback = true
        web = WKWebView(frame: .zero, configuration: settings)
        super.init(nibName: nil, bundle: nil)
        settings.userContentController.add(MessageRelay(self), name: "lifelog")
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func close() {
        refreshTimeout?.cancel()
        themeWatch = nil
        web.navigationDelegate = nil
        web.uiDelegate = nil
        web.configuration.userContentController.removeAllScriptMessageHandlers()
        web.stopLoading()
        proxy.close()
        view.window?.overrideUserInterfaceStyle = .unspecified
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Canvas")
        haptics.prepare()

        web.isOpaque = false
        web.backgroundColor = .clear
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.allowsLinkPreview = false
        // The page handles the notch and home indicator itself.
        web.scrollView.contentInsetAdjustmentBehavior = .never
        refresher.addTarget(self, action: #selector(pullToRefresh), for: .valueChanged)
        web.scrollView.refreshControl = refresher
        #if DEBUG
        web.isInspectable = true
        #endif

        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        // The page ends where the keyboard begins, so nothing hides behind it.
        view.keyboardLayoutGuide.usesBottomSafeArea = false
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])

        // Light or dark follows the page's own setting.
        themeWatch = web.observe(\.themeColor) { [weak self] web, _ in
            MainActor.assumeIsolated {
                self?.applyTheme(web.themeColor)
            }
        }
        web.load(URLRequest(url: ServerProxy.home))
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        applyStyle()
    }

    private func applyTheme(_ color: UIColor?) {
        guard let color else { return }
        var r: CGFloat = 1, g: CGFloat = 1, b: CGFloat = 1
        let dark: Bool
        if color.getRed(&r, green: &g, blue: &b, alpha: nil) {
            dark = (0.299 * r + 0.587 * g + 0.114 * b) < 0.5
        } else {
            var white: CGFloat = 1
            color.getWhite(&white, alpha: nil)
            dark = white < 0.5
        }
        view.backgroundColor = color
        refresher.tintColor = UIColor(named: "Accent")
        appliedStyle = dark ? .dark : .light
        applyStyle()
    }

    private func applyStyle() {
        guard appliedStyle != .unspecified else { return }
        overrideUserInterfaceStyle = appliedStyle
        view.window?.overrideUserInterfaceStyle = appliedStyle
    }

    @objc private func pullToRefresh() {
        haptics.impactOccurred()
        proxy.resetReachability()
        refreshTimeout?.cancel()
        refreshTimeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled else { return }
            self?.refresher.endRefreshing()
        }
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('lifelog:refresh'))") { [weak self] _, error in
            if error != nil { self?.refresher.endRefreshing() }
        }
    }

    fileprivate func receive(_ message: String) {
        switch message {
        case "tap":
            haptics.impactOccurred()
        case "change-server":
            onChangeServer()
        case "retry":
            proxy.resetReachability()
        case "refreshed":
            refreshTimeout?.cancel()
            refresher.endRefreshing()
        case "overlay:open":
            // Keep outer scroll and pull-to-refresh from fighting bottom-sheet drag gestures.
            if refresher.isRefreshing { refresher.endRefreshing() }
            web.scrollView.bounces = false
            web.scrollView.refreshControl = nil
        case "overlay:close":
            web.scrollView.bounces = true
            web.scrollView.refreshControl = refresher
        default:
            break
        }
    }

    /// Fetches the backup and offers to save or send it.
    private func shareBackup() {
        Task {
            guard let (data, _) = try? await URLSession.shared.data(from: server.appending(path: "api/v1/export")) else {
                show("The backup couldn’t be downloaded. Check that Lifelog is running.")
                return
            }
            let day = Date.now.formatted(.iso8601.year().month().day())
            let file = URL.temporaryDirectory.appending(path: "lifelog-\(day).json")
            guard (try? data.write(to: file)) != nil else { return }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            present(sheet, animated: true)
        }
    }

    private func show(_ message: String) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }

    /// Only before anything has ever been loaded; after that there is always a copy.
    private func couldNotOpen() {
        let alert = UIAlertController(title: "Can’t reach Lifelog", message: "Check that it’s running on your computer and that this iPhone is on the same network.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Try Again", style: .default) { [weak self] _ in
            self?.proxy.resetReachability()
            self?.web.load(URLRequest(url: ServerProxy.home))
        })
        alert.addAction(UIAlertAction(title: "Choose Another Server", style: .cancel) { [onChangeServer] _ in onChangeServer() })
        present(alert, animated: true)
    }
}

extension WebController: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        guard url.scheme == ServerProxy.scheme else {
            // Google and other sites open in Safari, where people are already signed in.
            if ["http", "https"].contains(url.scheme) { await UIApplication.shared.open(url) }
            return url.scheme == "about" || url.scheme == "blob" ? .allow : .cancel
        }
        if url.path.hasSuffix("/export") {
            shareBackup()
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https"].contains(url.scheme) { UIApplication.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if let error = error as? URLError, error.code != .cancelled { couldNotOpen() }
    }

    /// iOS reclaims memory from web pages in the background.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

/// WebKit holds on to its message handler; this keeps it from holding on to the screen.
private final class MessageRelay: NSObject, WKScriptMessageHandler {
    private weak var controller: WebController?

    init(_ controller: WebController) { self.controller = controller }

    func userContentController(_ content: WKUserContentController, didReceive message: WKScriptMessage) {
        if let text = message.body as? String { controller?.receive(text) }
    }
}
