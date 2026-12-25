import SwiftUI

@main
struct LifelogApp: App {
    /// Where Lifelog runs, such as http://my-mac.local:3001.
    @AppStorage("server") private var server: URL?
    @State private var choosingServer = false

    var body: some Scene {
        WindowGroup {
            if let server, !choosingServer {
                WebScreen(server: server) { choosingServer = true }
                    .id(server)
                    .ignoresSafeArea()
            } else {
                ConnectView(
                    initialAddress: server?.absoluteString ?? "",
                    onCancel: server != nil ? { choosingServer = false } : nil
                ) { next in
                    server = next
                    choosingServer = false
                }
            }
        }
    }
}
