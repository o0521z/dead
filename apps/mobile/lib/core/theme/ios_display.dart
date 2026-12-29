import 'dart:ui' show FrameTiming;

import 'package:flutter/foundation.dart' show defaultTargetPlatform, kIsWeb, TargetPlatform;
import 'package:flutter/services.dart';
import 'package:flutter/scheduler.dart' show SchedulerBinding;
import 'package:material_ui/material_ui.dart';

bool get isDockIos => !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

class IosDisplay extends StatefulWidget {
  const IosDisplay({super.key, required this.child});
  final Widget child;

  static bool glassOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<_GlassPolicy>()?.enabled ??
      false;

  @override
  State<IosDisplay> createState() => _IosDisplayState();
}

class _IosDisplayState extends State<IosDisplay> {
  final policy = const EventChannel('dockdesk/display').receiveBroadcastStream();

  int _slowFrames = 0;
  bool _overBudget = false;

  @override
  void initState() {
    super.initState();
    SchedulerBinding.instance.addTimingsCallback(_measure);
  }

  void _measure(List<FrameTiming> frames) {
    if (!mounted || _overBudget) return;
    for (final frame in frames) {
      _slowFrames = frame.rasterDuration.inMilliseconds > 20 ? _slowFrames + 1 : 0;
      if (_slowFrames >= 6) {
        setState(() => _overBudget = true);
        break;
      }
    }
  }

  @override
  void dispose() {
    SchedulerBinding.instance.removeTimingsCallback(_measure);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<dynamic>(
    stream: policy,
    builder: (context, snapshot) => _GlassPolicy(
      enabled: !_overBudget && snapshot.data == true &&
          !MediaQuery.highContrastOf(context) &&
          !MediaQuery.disableAnimationsOf(context),
      child: widget.child,
    ),
  );
}

class _GlassPolicy extends InheritedWidget {
  const _GlassPolicy({required this.enabled, required super.child});
  final bool enabled;

  @override
  bool updateShouldNotify(_GlassPolicy oldWidget) => enabled != oldWidget.enabled;
}
