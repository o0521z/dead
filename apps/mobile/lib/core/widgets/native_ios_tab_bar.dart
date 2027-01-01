import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

const _symbols = <String, String>{
  '桌面': 'square.grid.2x2',
  '通知': 'bell',
  '设置': 'gearshape',
  '搜索': 'magnifyingglass',
  '媒体库': 'play.rectangle',
  '活动': 'bolt',
  '电影': 'film',
  '剧集': 'tv',
  '动漫': 'sparkles',
};

class NativeIosTabBar extends StatefulWidget {
  const NativeIosTabBar({
    super.key,
    required this.labels,
    required this.selectedIndex,
    required this.onSelected,
    this.badgeIndex = -1,
    this.unread = false,
  });

  final List<String> labels;
  final int selectedIndex;
  final ValueChanged<int> onSelected;
  final int badgeIndex;
  final bool unread;

  @override
  State<NativeIosTabBar> createState() => _NativeIosTabBarState();
}

class _NativeIosTabBarState extends State<NativeIosTabBar> {
  MethodChannel? _channel;
  double? _nativeHeight;
  List<Rect> _frames = const [];

  Map<String, Object?> _params(BuildContext context) {
    final tint = Theme.of(context).colorScheme.primary;
    return {
      'labels': widget.labels,
      'symbols': [
        for (final label in widget.labels) _symbols[label] ?? 'circle',
      ],
      'selectedIndex': widget.selectedIndex,
      'badgeIndex': widget.badgeIndex,
      'unread': widget.unread,
      'dark': Theme.of(context).brightness == Brightness.dark,
      'tint': tint.toARGB32(),
    };
  }

  @override
  void didUpdateWidget(covariant NativeIosTabBar oldWidget) {
    super.didUpdateWidget(oldWidget);
    _channel?.invokeMethod<void>('update', _params(context));
  }

  @override
  void dispose() {
    _channel?.setMethodCallHandler(null);
    super.dispose();
  }

  void _selectAt(Offset local) {
    final index = _indexAt(local.dx);
    if (index != null && index != widget.selectedIndex) {
      FocusManager.instance.primaryFocus?.unfocus();
      widget.onSelected(index);
    }
  }

  int? _indexAt(double x) {
    if (_frames.length == widget.labels.length) {
      for (var i = 0; i < _frames.length; i++) {
        if (x >= _frames[i].left && x <= _frames[i].right) return i;
      }
      var nearest = 0;
      var best = double.infinity;
      for (var i = 0; i < _frames.length; i++) {
        final distance = (x - _frames[i].center.dx).abs();
        if (distance < best) {
          best = distance;
          nearest = i;
        }
      }
      return nearest;
    }
    if (widget.labels.isEmpty) return null;
    final width = context.size?.width ?? 0;
    if (width <= 0) return null;
    return (x / width * widget.labels.length)
        .floor()
        .clamp(0, widget.labels.length - 1);
  }

  Future<void> _onPlatformCall(MethodCall call) async {
    if (call.method == 'height' && call.arguments is num) {
      final height = (call.arguments as num).toDouble();
      if (_nativeHeight == null || (height - _nativeHeight!).abs() > 0.5) {
        setState(() => _nativeHeight = height);
      }
      return;
    }
    if (call.method == 'frames' && call.arguments is List) {
      final frames = <Rect>[
        for (final item in call.arguments as List)
          if (item is Map)
            Rect.fromLTWH(
              (item['x'] as num).toDouble(),
              (item['y'] as num).toDouble(),
              (item['w'] as num).toDouble(),
              (item['h'] as num).toDouble(),
            ),
      ];
      if (frames.length == widget.labels.length && !_sameFrames(frames)) {
        setState(() => _frames = frames);
      }
    }
  }

  bool _sameFrames(List<Rect> frames) {
    if (frames.length != _frames.length) return false;
    for (var i = 0; i < frames.length; i++) {
      if (frames[i] != _frames[i]) return false;
    }
    return true;
  }

  @override
  Widget build(BuildContext context) {
    final fallback = 49 + MediaQuery.paddingOf(context).bottom + 12;
    return SizedBox(
      height: _nativeHeight ?? fallback,
      child: Stack(
        children: [
          Positioned.fill(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTapUp: (details) => _selectAt(details.localPosition),
              child: IgnorePointer(
                child: UiKitView(
                  viewType: 'dockdesk/native_tab_bar',
                  creationParams: _params(context),
                  creationParamsCodec: const StandardMessageCodec(),
                  onPlatformViewCreated: (id) {
                    final channel = MethodChannel('dockdesk/native_tab_bar_$id');
                    channel.setMethodCallHandler(_onPlatformCall);
                    _channel = channel;
                    channel.invokeMethod<void>('update', _params(context));
                  },
                ),
              ),
            ),
          ),
          for (var i = 0; i < _frames.length; i++)
            Positioned.fromRect(
              rect: _frames[i],
              child: IgnorePointer(
                child: Semantics(
                  button: true,
                  selected: i == widget.selectedIndex,
                  label: widget.labels[i],
                  onTap: () {
                    if (i != widget.selectedIndex) widget.onSelected(i);
                  },
                  child: const SizedBox.expand(),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

bool get usesNativeIosTabBar =>
    !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;
