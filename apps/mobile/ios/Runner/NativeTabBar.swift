import Flutter
import UIKit

enum NativeTabBarPlugin {
  static let viewType = "dockdesk/native_tab_bar"

  static func register(with registry: FlutterPluginRegistry) {
    guard let registrar = registry.registrar(forPlugin: "DockDeskNativeTabBar") else { return }
    registrar.register(
      NativeTabBarFactory(messenger: registrar.messenger()),
      withId: viewType
    )
  }
}

final class NativeTabBarFactory: NSObject, FlutterPlatformViewFactory {
  private let messenger: FlutterBinaryMessenger

  init(messenger: FlutterBinaryMessenger) {
    self.messenger = messenger
    super.init()
  }

  func createArgsCodec() -> FlutterMessageCodec & NSObjectProtocol {
    FlutterStandardMessageCodec.sharedInstance()
  }

  func create(
    withFrame frame: CGRect,
    viewIdentifier viewId: Int64,
    arguments args: Any?
  ) -> FlutterPlatformView {
    NativeTabBarPlatformView(
      frame: frame,
      viewId: viewId,
      args: args as? [String: Any],
      messenger: messenger
    )
  }
}

final class NativeTabBarPlatformView: NSObject, FlutterPlatformView {
  private let container = NativeTabBarContainer()
  private let tabBar = UITabBar()
  private let channel: FlutterMethodChannel
  private var badgeIndex = -1

  init(frame: CGRect, viewId: Int64, args: [String: Any]?, messenger: FlutterBinaryMessenger) {
    channel = FlutterMethodChannel(
      name: "dockdesk/native_tab_bar_\(viewId)",
      binaryMessenger: messenger
    )
    super.init()
    container.frame = frame
    container.backgroundColor = .clear
    container.isOpaque = false
    container.isUserInteractionEnabled = false
    tabBar.isTranslucent = true
    tabBar.isUserInteractionEnabled = false
    tabBar.accessibilityElementsHidden = true
    tabBar.translatesAutoresizingMaskIntoConstraints = false
    container.addSubview(tabBar)
    NSLayoutConstraint.activate([
      tabBar.leadingAnchor.constraint(equalTo: container.leadingAnchor),
      tabBar.trailingAnchor.constraint(equalTo: container.trailingAnchor),
      tabBar.bottomAnchor.constraint(equalTo: container.bottomAnchor),
    ])
    container.onLayout = { [weak self] in self?.reportLayout() }
    channel.setMethodCallHandler { [weak self] call, result in
      self?.handle(call, result: result)
    }
    apply(args)
  }

  func view() -> UIView { container }

  private func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    if call.method == "update" {
      apply(call.arguments as? [String: Any])
      result(nil)
      return
    }
    result(FlutterMethodNotImplemented)
  }

  private func apply(_ args: [String: Any]?) {
    guard let args else { return }
    let labels = args["labels"] as? [String] ?? []
    let symbols = args["symbols"] as? [String] ?? []
    let selected = args["selectedIndex"] as? Int ?? 0
    badgeIndex = args["badgeIndex"] as? Int ?? -1
    let unread = args["unread"] as? Bool ?? false
    let dark = args["dark"] as? Bool ?? true
    container.overrideUserInterfaceStyle = dark ? .dark : .light

    if let tint = args["tint"] as? Int {
      tabBar.tintColor = UIColor(
        red: CGFloat((tint >> 16) & 0xFF) / 255,
        green: CGFloat((tint >> 8) & 0xFF) / 255,
        blue: CGFloat(tint & 0xFF) / 255,
        alpha: CGFloat((tint >> 24) & 0xFF) / 255
      )
    }

    let items = labels.enumerated().map { index, label in
      let symbol = index < symbols.count ? symbols[index] : "circle"
      let item = UITabBarItem(
        title: label,
        image: UIImage(systemName: symbol),
        tag: index
      )
      item.badgeValue = unread && index == badgeIndex ? " " : nil
      return item
    }
    tabBar.items = items
    if items.indices.contains(selected) {
      tabBar.selectedItem = items[selected]
    }
    container.setNeedsLayout()
    container.layoutIfNeeded()
    reportLayout()
  }

  private func reportLayout() {
    let fitted = tabBar.sizeThatFits(
      CGSize(width: container.bounds.width, height: UIView.layoutFittingCompressedSize.height)
    ).height
    let height = max(fitted, tabBar.bounds.height)
    if height > 1 {
      channel.invokeMethod("height", arguments: height)
    }
    let buttons = tabButtons()
    guard !buttons.isEmpty else { return }
    let frames = buttons.map { button -> [String: Double] in
      let rect = button.convert(button.bounds, to: container)
      return [
        "x": Double(rect.minX),
        "y": Double(rect.minY),
        "w": Double(rect.width),
        "h": Double(rect.height),
      ]
    }
    channel.invokeMethod("frames", arguments: frames)
  }

  private func tabButtons() -> [UIView] {
    var found: [UIView] = []
    func walk(_ view: UIView) {
      if String(describing: type(of: view)).contains("TabButton") {
        found.append(view)
        return
      }
      for child in view.subviews { walk(child) }
    }
    walk(tabBar)
    var unique: [UIView] = []
    for button in found {
      let rect = button.convert(button.bounds, to: container)
      guard rect.width > 1, rect.height > 1, rect.minY >= 0 else { continue }
      let duplicate = unique.contains {
        $0.convert($0.bounds, to: container).integral == rect.integral
      }
      if !duplicate { unique.append(button) }
    }
    return unique.sorted {
      $0.convert($0.bounds, to: container).minX < $1.convert($1.bounds, to: container).minX
    }
  }
}

final class NativeTabBarContainer: UIView {
  var onLayout: (() -> Void)?

  override func layoutSubviews() {
    super.layoutSubviews()
    onLayout?()
  }
}
