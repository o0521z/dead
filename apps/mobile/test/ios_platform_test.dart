import 'package:dockdesk/core/platform.dart';
import 'package:dockdesk/features/desktop/data/app_update.dart';
import 'package:dockdesk/features/desktop/presentation/widgets/app_update_dialog.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pub_semver/pub_semver.dart';

void main() {
  testWidgets('iOS update dialog shows release notes without installing an APK',
      (tester) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    final update = (
      installed: Version.parse('0.1.44'),
      release: AppRelease(
        version: Version.parse('0.1.45'),
        notes: 'iOS 启动与通知权限说明',
        universal: Uri.parse(
            'https://github.com/o0521z/dead/releases/download/v0.1.45/DockDesk-v0.1.45-universal.apk'),
      ),
    );
    await tester.pumpWidget(ProviderScope(
      child: MaterialApp(
        home: Consumer(builder: (context, ref, _) {
          return Scaffold(
            body: TextButton(
              onPressed: () =>
                  showAppUpdate(context, ref, update, automatic: false),
              child: const Text('open'),
            ),
          );
        }),
      ),
    ));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('发现新版本'), findsOneWidget);
    expect(find.text('iOS 启动与通知权限说明'), findsOneWidget);
    expect(find.text('iOS 暂不支持应用内安装更新，可在 GitHub 发布页查看新版本。'),
        findsOneWidget);
    expect(find.text('立即更新'), findsNothing);
    expect(find.text('浏览器下载'), findsNothing);
    expect(find.text('查看发布页'), findsOneWidget);
    expect(isIosApp, isTrue);
    expect(notificationPermissionHint, contains('iOS 设置'));
  });
}
