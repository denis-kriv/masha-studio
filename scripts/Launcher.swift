import AppKit
import Foundation

// The Dock app only owns the server process it started. A second launch
// against a running studio opens the editor and exits without stopping it.
@main
@MainActor
final class Launcher: NSObject, NSApplicationDelegate {
    private let child = Process()
    private let env = ProcessInfo.processInfo.environment
    private lazy var support = URL(fileURLWithPath: env["MASHA_HOME"] ??
        NSHomeDirectory() + "/Library/Application Support/Masha Studio")
    private lazy var url = URL(string: "http://127.0.0.1:" + (env["MASHA_PORT"] ?? "8743"))!
    private lazy var log = support.appendingPathComponent("studio.log")
    private var quitting = false

    static func main() {
        let app = NSApplication.shared
        let launcher = Launcher()
        app.delegate = launcher
        app.setActivationPolicy(launcher.env["MASHA_NO_OPEN"] == nil ? .regular : .accessory)
        withExtendedLifetime(launcher) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let bar = NSMenu()
        let menu = NSMenu(title: "Masha Studio")
        let root = NSMenuItem()
        root.submenu = menu
        bar.addItem(root)
        menu.addItem(withTitle: "Открыть редактор", action: #selector(openEditor), keyEquivalent: "o").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "Завершить Masha Studio", action: #selector(NSApp.terminate(_:)), keyEquivalent: "q")
        NSApp.mainMenu = bar
        do {
            try Data().write(to: log, options: .atomic)
            let output = try FileHandle(forWritingTo: log)
            child.executableURL = URL(fileURLWithPath: "/bin/zsh")
            child.arguments = [support.appendingPathComponent("runtime/scripts/start.zsh").path]
            // A background restart should still respond to subsequent clicks in the Dock.
            if CommandLine.arguments.contains("--background") {
                child.environment = env.merging(["MASHA_NO_OPEN": "1"]) { _, value in value }
            }
            child.standardOutput = output
            child.standardError = output
            child.terminationHandler = { process in
                let status = process.terminationStatus
                DispatchQueue.main.async {
                    if self.quitting {
                        NSApp.reply(toApplicationShouldTerminate: true)
                    } else {
                        if status != 0 { self.problem("Не удалось запустить студию. Проверьте журнал " + self.log.path) }
                        NSApp.terminate(nil)
                    }
                }
            }
            try child.run()
            try? output.close()
        } catch {
            problem("Повторите make install в папке проекта.\n" + error.localizedDescription)
            NSApp.terminate(nil)
        }
    }

    @objc private func openEditor() {
        if env["MASHA_NO_OPEN"] == nil {
            NSWorkspace.shared.open(URL(string: url.absoluteString + "/#projects")!)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openEditor()
        return true
    }

    private func problem(_ message: String) {
        if env["MASHA_NO_OPEN"] != nil {
            FileHandle.standardError.write(Data((message + "\n").utf8))
            return
        }
        let alert = NSAlert()
        alert.messageText = "Masha Studio"
        alert.informativeText = message
        alert.addButton(withTitle: "Закрыть")
        alert.runModal()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard child.isRunning else { return .terminateNow }
        if quitting { return .terminateLater }
        var request = URLRequest(url: url.appendingPathComponent("api/info"))
        request.timeoutInterval = 2
        request.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: request) { data, _, _ in
            let info = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let busy = info?["busy"] as? Bool == true
            DispatchQueue.main.async {
                if busy {
                    self.problem("Сейчас обрабатываются файлы. Завершите студию после окончания задач.")
                    sender.reply(toApplicationShouldTerminate: false)
                } else if self.child.isRunning {
                    self.quitting = true
                    self.child.interrupt()
                } else {
                    sender.reply(toApplicationShouldTerminate: true)
                }
            }
        }.resume()
        return .terminateLater
    }
}
