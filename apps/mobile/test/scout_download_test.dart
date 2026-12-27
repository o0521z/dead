import 'package:dockdesk/modules/mediary_scout/data/models/scout_activity.dart';
import 'package:dockdesk/modules/mediary_scout/data/models/scout_config.dart';
import 'package:dockdesk/modules/mediary_scout/presentation/tabs/scout_activity_tab.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('local workspace shows free space', () {
    expect(
      ScoutStorage.fromJson({
        'id': 'nas',
        'brand': 'local',
        'freeBytes': 2147483648,
      }).label,
      '本地 NAS · 剩余 2.0 GiB',
    );
  });
  for (final engine in ['qb', 'aria2']) {
    testWidgets('download $engine confirms cancellation', (tester) async {
      var cancelled = false;
      final item = ScoutActivity.fromJson({
        'workflowRunId': 'r',
        'title': '测试',
        'status': 'downloading',
        'progress': {
          'percent': 45,
          'speed': 2097152,
          'eta': 90,
          'engine': engine,
        },
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ScoutDownloadCard(
              item: item,
              onCancel: () => cancelled = true,
            ),
          ),
        ),
      );
      expect(
        find.text(engine == 'qb' ? 'BT / qBittorrent' : '网盘直链 / aria2'),
        findsOneWidget,
      );
      expect(find.text('45% · 2.00 MB/s · 剩余 0:01:30'), findsOneWidget);
      expect(
        tester
            .widget<LinearProgressIndicator>(
              find.byType(LinearProgressIndicator),
            )
            .value,
        0.45,
      );
      await tester.tap(find.text('取消下载'));
      await tester.pumpAndSettle();
      expect(cancelled, isFalse);
      await tester.tap(find.text('确认取消'));
      await tester.pumpAndSettle();
      expect(cancelled, isTrue);
    });
  }
}
