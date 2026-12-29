import Flutter
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = self as? UNUserNotificationCenterDelegate
    GeneratedPluginRegistrant.register(with: self)
    if let registrar = registrar(forPlugin: "DockDeskDisplay") {
      FlutterEventChannel(name: "dockdesk/display", binaryMessenger: registrar.messenger())
        .setStreamHandler(DisplayPolicy())
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}

// Only a rendering preference crosses the channel. Never forward device identifiers.
private final class DisplayPolicy: NSObject, FlutterStreamHandler {
  private var sink: FlutterEventSink?

  func onListen(withArguments arguments: Any?, eventSink events: @escaping FlutterEventSink) -> FlutterError? {
    sink = events
    for name in [
      UIAccessibility.reduceTransparencyStatusDidChangeNotification,
      UIAccessibility.darkerSystemColorsStatusDidChangeNotification,
      Notification.Name.NSProcessInfoPowerStateDidChange,
      ProcessInfo.thermalStateDidChangeNotification,
      UIApplication.didBecomeActiveNotification
    ] {
      NotificationCenter.default.addObserver(self, selector: #selector(refresh), name: name, object: nil)
    }
    refresh()
    return nil
  }

  @objc private func refresh() {
    DispatchQueue.main.async { [weak self] in
      let process = ProcessInfo.processInfo
      self?.sink?(!UIAccessibility.isReduceTransparencyEnabled &&
        !UIAccessibility.isDarkerSystemColorsEnabled &&
        !process.isLowPowerModeEnabled &&
        process.thermalState == .nominal &&
        process.activeProcessorCount >= 4)
    }
  }

  func onCancel(withArguments arguments: Any?) -> FlutterError? {
    NotificationCenter.default.removeObserver(self)
    sink = nil
    return nil
  }
}
