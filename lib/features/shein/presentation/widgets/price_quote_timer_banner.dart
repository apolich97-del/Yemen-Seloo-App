import 'package:flutter/material.dart';

/// حالة صلاحية عرض السعر (24 ساعة من لحظة التسعير).
class PriceQuoteValidity {
  PriceQuoteValidity._();

  static const Duration validityWindow = Duration(hours: 24);

  static Duration remaining(DateTime? pricedAt, {DateTime? now}) {
    if (pricedAt == null) return Duration.zero;
    final DateTime current = now ?? DateTime.now();
    final DateTime expiresAt = pricedAt.add(validityWindow);
    final Duration diff = expiresAt.difference(current);
    return diff.isNegative ? Duration.zero : diff;
  }

  static bool isExpired(DateTime? pricedAt, {DateTime? now}) {
    if (pricedAt == null) return false;
    return remaining(pricedAt, now: now) <= Duration.zero;
  }

  static String formatHms(Duration d) {
    final int totalSec = d.inSeconds < 0 ? 0 : d.inSeconds;
    final int h = totalSec ~/ 3600;
    final int m = (totalSec % 3600) ~/ 60;
    final int s = totalSec % 60;
    return '${h.toString().padLeft(2, '0')}:'
        '${m.toString().padLeft(2, '0')}:'
        '${s.toString().padLeft(2, '0')}';
  }
}

/// شريط العد التنازلي لصلاحية السعر لمدة 24 ساعة في أعلى شاشة المطابقة.
class PriceQuoteTimerBanner extends StatelessWidget {
  const PriceQuoteTimerBanner({
    super.key,
    required this.pricedAt,
    required this.remaining,
    required this.isExpired,
  });

  final DateTime? pricedAt;
  final Duration remaining;
  final bool isExpired;

  @override
  Widget build(BuildContext context) {
    if (pricedAt == null) return const SizedBox.shrink();

    final Color bg =
        isExpired ? const Color(0xFFFEF2F2) : const Color(0xFFEEF2FF);
    final Color border =
        isExpired ? const Color(0xFFDC2626) : const Color(0xFF4F46E5);
    final Color fg =
        isExpired ? const Color(0xFF991B1B) : const Color(0xFF312E81);

    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: border.withOpacity(0.55)),
      ),
      child: Row(
        children: <Widget>[
          Icon(
            isExpired ? Icons.timer_off_outlined : Icons.timer_outlined,
            size: 19,
            color: fg,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              isExpired
                  ? 'انتهت صلاحية السعر، يرجى إعادة التسعير'
                  : 'صلاحية التسعيرة المعتمدة: ${PriceQuoteValidity.formatHms(remaining)} (24 ساعة)',
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w900,
                color: fg,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
