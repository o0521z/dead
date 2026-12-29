import 'dart:ui' show ImageFilter;

import 'package:flutter/semantics.dart' show OrdinalSortKey;
import 'package:material_ui/material_ui.dart';

import '../theme/ios_display.dart';

class IosDock extends StatelessWidget {
  const IosDock({
    super.key,
    required this.labels,
    required this.selected,
    required this.icons,
    this.badgeIndex,
    required this.onSelect,
  });

  final List<String> labels;
  final int selected;
  final List<IconData> icons;
  final int? badgeIndex;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.viewInsetsOf(context).bottom > 0) {
      return const SizedBox.shrink();
    }
    final glass = IosDisplay.glassOf(context);
    final dark = Theme.of(context).brightness == Brightness.dark;
    final ink = dark ? Colors.white : Colors.black;
    final surface = dark ? const Color(0xff101216) : Colors.white;
    final compact = MediaQuery.sizeOf(context).height < 450 ||
        MediaQuery.textScalerOf(context).scale(12) > 22;
    const radius = BorderRadius.all(Radius.circular(28));
    final panel = DecoratedBox(
      decoration: BoxDecoration(
        color: surface.withValues(alpha: glass ? .90 : 1),
        border: Border.all(color: ink.withValues(alpha: glass ? .24 : .52)),
        borderRadius: radius,
      ),
      child: Padding(
        padding: const EdgeInsets.all(5),
        child: Row(
          spacing: 4,
          children: [
            for (var i = 0; i < labels.length; i++)
              Expanded(
                child: _item(context, i, icons[i], ink, compact,
                    badgeIndex == i),
              ),
          ],
        ),
      ),
    );
    return SafeArea(
      top: false,
      minimum: const EdgeInsets.fromLTRB(12, 4, 12, 8),
      child: Center(
        heightFactor: 1,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: DecoratedBox(
            decoration: const BoxDecoration(
              borderRadius: radius,
              boxShadow: [BoxShadow(color: Color(0x26000000), blurRadius: 12)],
            ),
            child: ClipRRect(
              borderRadius: radius,
              child: glass
                  ? BackdropFilter(
                      filter: ImageFilter.blur(sigmaX: 12, sigmaY: 12),
                      child: panel,
                    )
                  : panel,
            ),
          ),
        ),
      ),
    );
  }

  Widget _item(BuildContext context, int index, IconData icon, Color ink,
      bool compact, bool hasNews) {
    final active = selected == index;
    final label = labels[index];
    void select() {
      FocusManager.instance.primaryFocus?.unfocus();
      if (!active) onSelect(index);
    }

    return Semantics(
      button: true,
      selected: active,
      label: hasNews ? '$label，有未读通知' : label,
      sortKey: OrdinalSortKey(index.toDouble()),
      onTap: select,
      excludeSemantics: true,
      child: Tooltip(
        message: label,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: select,
          child: Container(
            constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
            padding: const EdgeInsets.symmetric(vertical: 4),
            decoration: BoxDecoration(
              color: active
                  ? Theme.of(context).colorScheme.primary.withValues(alpha: .14)
                  : null,
              borderRadius: BorderRadius.circular(22),
              border: active ? Border.all(color: ink) : null,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Badge(
                  isLabelVisible: hasNews,
                  child: Icon(icon, size: 22, color: ink),
                ),
                if (!compact)
                  Text(label, textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: ink)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
