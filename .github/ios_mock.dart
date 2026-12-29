import 'dart:io';

import 'package:dockdesk/main.dart' as app;
import 'package:dockdesk/core/widgets/ios_dock.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Offline extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) =>
      super.createHttpClient(context)
        ..connectionFactory = (_, _, _) => throw StateError('Offline demo');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('Mock desktop opens Scout search and library', (tester) async {
    await (await SharedPreferences.getInstance())
        .setString('auto_check_app_updates', 'false');
    HttpOverrides.global = _Offline();
    try {
      await app.main();
      Future<void> waitFor(Finder target) async {
        for (var i = 0; i < 100 && target.evaluate().isEmpty; i++) {
          await tester.pump(const Duration(milliseconds: 150));
        }
        expect(target, findsOneWidget);
        await tester.pump(const Duration(milliseconds: 500));
      }

      final demo = find.text('进入 Mock 演示模式');
      await waitFor(demo);
      await tester.ensureVisible(demo);
      await tester.pumpAndSettle();
      await tester.tap(demo);
      final scout = find.text('巡影 Scout');
      await waitFor(scout);
      debugPrint('DOCKDESK_MOCK_DESKTOP');
      await tester.ensureVisible(scout);
      await tester.tap(scout);
      await waitFor(find.text('搜索与获取'));
      debugPrint('DOCKDESK_SCOUT_SEARCH');
      final library = find.descendant(
          of: find.byType(IosDock), matching: find.text('媒体库'));
      await tester.tap(library);
      await tester.pumpAndSettle();
      expect(tester.widget<IosDock>(find.byType(IosDock)).selected, 1);
      debugPrint('DOCKDESK_SCOUT_LIBRARY');
    } finally {
      HttpOverrides.global = null;
    }
  });
}
