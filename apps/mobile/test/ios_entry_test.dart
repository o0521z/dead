import 'package:dockdesk/main.dart' as app;
import 'package:dockdesk/core/widgets/ios_dock.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('dock keeps targets in safe bounds after rotation and scaling',
      (tester) async {
    final semantics = tester.ensureSemantics();
    addTearDown(semantics.dispose);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    for (final size in [const Size(320, 640), const Size(640, 320)]) {
      tester.view.physicalSize = size;
      final side = size.width > size.height ? 44.0 : 0.0;
      await tester.pumpWidget(MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(
            size: size,
            padding: EdgeInsets.fromLTRB(side, 0, side, 34),
            textScaler: TextScaler.linear(2.5),
            highContrast: true,
          ),
          child: Scaffold(
            bottomNavigationBar: IosDock(
              labels: const ['搜索', '媒体库', '活动', '通知'],
              icons: const [Icons.search, Icons.tv, Icons.bolt, Icons.notifications],
              selected: 0,
              badgeIndex: 3,
              onSelect: (_) {},
            ),
          ),
        ),
      ));
      expect(find.byType(BackdropFilter), findsNothing);
      for (final label in ['搜索', '媒体库', '活动', '通知，有未读通知']) {
        final rect = tester.getRect(find.bySemanticsLabel(label));
        expect(rect.width, greaterThanOrEqualTo(44));
        expect(rect.height, greaterThanOrEqualTo(44));
        expect(rect.left, greaterThanOrEqualTo(side));
        expect(rect.right, lessThanOrEqualTo(size.width - side));
        expect(rect.bottom, lessThanOrEqualTo(size.height - 34));
      }
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('iOS entry, demo, Scout, interrupted and completed edge pop',
      (tester) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    IOSFlutterLocalNotificationsPlugin.registerWith();
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
    const channel = MethodChannel('dockdesk/display');
    final messenger = tester.binding.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(channel, (_) async => null);
    addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = const Size(390, 844)
      ..padding = const FakeViewPadding(top: 59, bottom: 34);
    addTearDown(tester.view.reset);
    await app.main();
    await tester.pumpAndSettle();
    final demo = find.text('进入 Mock 演示模式');
    await tester.scrollUntilVisible(demo, 220,
        scrollable: find.byType(Scrollable).first);
    await tester.tap(demo);
    await tester.pumpAndSettle();
    final tab = find.descendant(
        of: find.byType(IosDock), matching: find.byType(GestureDetector));
    expect(tester.getRect(tab.first).bottom, lessThanOrEqualTo(810));
    expect(tester.getSize(tab.first).height, greaterThanOrEqualTo(44));
    await tester.tap(find.text('巡影 Scout'));
    await tester.pumpAndSettle();
    expect(find.text('搜索与获取'), findsOneWidget);
    await tester.enterText(find.byType(TextField).hitTestable(), '潮汐');
    await tester.pump();
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    await tester.pumpAndSettle();
    expect(find.text('媒体库'), findsNothing);
    tester.view.resetViewInsets();
    await tester.pumpAndSettle();

    Future<void> swipe(double dx) async {
      await tester.timedDragFrom(const Offset(1, 260), Offset(dx, 0),
          const Duration(milliseconds: 650));
      await tester.pumpAndSettle();
    }

    await swipe(70);
    expect(find.text('潮汐'), findsOneWidget);
    await swipe(320);
    expect(find.byTooltip('添加节点'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
