import 'package:flutter/foundation.dart';

bool get isIosApp => !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

bool get isAndroidApp =>
    !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

String get notificationPermissionHint => isIosApp
    ? '请在 iOS 设置的「通知」中允许 DockDesk 发送通知。'
    : '通知权限未授权，请在系统或卓易通设置中允许 DockDesk 通知。';
