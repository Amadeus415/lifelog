import Network
import SwiftUI
import UIKit

/// Finds Lifelog on the local network, or takes an address by hand.
struct ConnectView: View {
    let initialAddress: String
    let onCancel: (() -> Void)?
    let onConnect: (URL) -> Void

    @Environment(\.scenePhase) private var phase
    @State private var finder = ServerFinder()
    @State private var address: String
    @State private var connectingTo: URL?
    @State private var problem: String?

    init(initialAddress: String = "", onCancel: (() -> Void)? = nil, onConnect: @escaping (URL) -> Void) {
        self.initialAddress = initialAddress
        self.onCancel = onCancel
        self.onConnect = onConnect
        _address = State(initialValue: initialAddress)
    }

    private var checking: Bool { connectingTo != nil }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ForEach(finder.servers) { found in
                        Button { connect(to: found.url) } label: {
                            HStack(spacing: 12) {
                                Label {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(found.name)
                                        Text(found.url.host(percentEncoded: false) ?? found.url.absoluteString)
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                } icon: {
                                    Image(systemName: "desktopcomputer")
                                }
                                Spacer()
                                if connectingTo == found.url {
                                    ProgressView()
                                }
                            }
                        }
                    }
                    if finder.servers.isEmpty {
                        if finder.blocked {
                            VStack(alignment: .leading, spacing: 8) {
                                Label("Local Network access is off", systemImage: "wifi.exclamationmark")
                                    .font(.subheadline.weight(.medium))
                                Text("Turn on Local Network so Lifelog can find your computer automatically.")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                Button("Open Settings") {
                                    if let url = URL(string: UIApplication.openSettingsURLString) {
                                        UIApplication.shared.open(url)
                                    }
                                }
                                .font(.subheadline.weight(.medium))
                            }
                            .padding(.vertical, 4)
                        } else {
                            HStack(spacing: 12) {
                                ProgressView()
                                Text("Looking for Lifelog").foregroundStyle(.secondary)
                            }
                        }
                    }
                } header: {
                    Text("On this network")
                } footer: {
                    Text("Start Lifelog on your computer, and join the same Wi-Fi here.")
                }

                Section {
                    TextField("my-mac.local:3001", text: $address)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.go)
                        .onSubmit(connectToAddress)
                    Button(action: connectToAddress) {
                        HStack {
                            Text(checking ? "Connecting…" : "Connect")
                            Spacer()
                            if checking && !finder.servers.contains(where: { $0.url == connectingTo }) {
                                ProgressView()
                            }
                        }
                    }
                    .disabled(address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                } header: {
                    Text("Or type its address")
                } footer: {
                    if let problem { Text(problem).foregroundStyle(.red) }
                }
            }
            .disabled(checking)
            .navigationTitle("Lifelog")
            .toolbar {
                if let onCancel {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel", action: onCancel)
                    }
                }
            }
        }
        // Looks again on every return, such as from allowing Local Network in Settings.
        .onChange(of: phase, initial: true) { if phase == .active { finder.start() } }
        .onDisappear { finder.stop() }
    }

    private func connectToAddress() {
        guard let url = ServerAddress.parse(address) else {
            problem = "That doesn’t look like an address."
            return
        }
        connect(to: url)
    }

    private func connect(to url: URL) {
        connectingTo = url
        problem = nil
        Task {
            defer { connectingTo = nil }
            if await ServerAddress.answers(url) {
                onConnect(url)
            } else {
                problem = "Lifelog didn’t answer at \(url.absoluteString). Check that it’s running, and that Settings → Lifelog → Local Network is on."
            }
        }
    }
}

enum ServerAddress {
    /// Accepts "my-mac.local", "192.168.1.42:3001" or a full address, and fills in what's missing.
    static func parse(_ text: String) -> URL? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              var parts = URLComponents(string: trimmed.contains("://") ? trimmed : "http://\(trimmed)"),
              let scheme = parts.scheme?.lowercased(),
              ["http", "https"].contains(scheme),
              let host = parts.host, !host.isEmpty else { return nil }
        parts.scheme = scheme
        if parts.port == nil && scheme == "http" { parts.port = 3001 }
        parts.path = ""
        parts.query = nil
        parts.fragment = nil
        return parts.url
    }

    static func answers(_ url: URL) async -> Bool {
        struct Health: Decodable { let status: String }
        let request = URLRequest(url: url.appending(path: "api/v1/health"), timeoutInterval: 8)
        guard let (data, _) = try? await URLSession.shared.data(for: request) else { return false }
        return (try? JSONDecoder().decode(Health.self, from: data))?.status == "ok"
    }
}

/// Listens for what server/src/services/bonjour.ts announces.
@MainActor @Observable
final class ServerFinder {
    struct Server: Identifiable {
        let name: String
        let url: URL
        var id: URL { url }
    }

    private(set) var servers: [Server] = []
    private(set) var blocked = false
    private var browser: NWBrowser?

    func start() {
        stop()
        blocked = false
        let browser = NWBrowser(for: .bonjourWithTXTRecord(type: "_lifelog._tcp", domain: nil), using: .tcp)
        browser.stateUpdateHandler = { [weak self] state in
            MainActor.assumeIsolated {
                switch state {
                case .waiting, .failed:
                    self?.blocked = true
                case .ready:
                    self?.blocked = false
                default:
                    break
                }
            }
        }
        browser.browseResultsChangedHandler = { [weak self] results, _ in
            let found = results.compactMap { result -> Server? in
                guard case let .service(name, _, _, _) = result.endpoint, case let .bonjour(record) = result.metadata,
                      let url = record["url"].flatMap(URL.init(string:)) else { return nil }
                return Server(name: name, url: url)
            }
            MainActor.assumeIsolated {
                self?.blocked = false
                self?.servers = found.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
            }
        }
        browser.start(queue: .main)
        self.browser = browser
    }

    func stop() {
        browser?.cancel()
        browser = nil
    }
}
