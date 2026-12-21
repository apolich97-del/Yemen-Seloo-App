import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/services/push_service.dart';
import 'package:yemen_seloo/features/admin/data/notification_settings_service.dart';
import 'package:yemen_seloo/core/models/currency.dart';
import 'package:yemen_seloo/core/models/order.dart';
import 'package:yemen_seloo/features/orders/smart_support_sheet.dart';
import 'package:yemen_seloo/features/support_requests/data/support_requests_service.dart';

void main() {
  group('SupportRequestsService', () {
    test('normalizes Yemen phone numbers for wa.me links', () {
      expect(
        SupportRequestsService.normalizeYemenPhoneDigits('771234567'),
        '967771234567',
      );
      expect(
        SupportRequestsService.normalizeYemenPhoneDigits('0771234567'),
        '967771234567',
      );
      expect(
        SupportRequestsService.normalizeYemenPhoneDigits('+967 770-518-757'),
        '967770518757',
      );
      expect(
        SupportRequestsService.normalizeYemenPhoneDigits('00967770518757'),
        '967770518757',
      );
    });

    test('builds wa.me URL with encoded Arabic message', () {
      final url = SupportRequestsService.buildWhatsappUrl(
        '771234567',
        message: 'مرحباً عميلنا العزيز',
      );
      expect(url.startsWith('https://wa.me/967771234567?text='), isTrue);
      expect(url.contains(Uri.encodeComponent('مرحباً عميلنا العزيز')), isTrue);
    });

    test('SupportRequest.fromMap parses fields and status labels accurately', () {
      final req = SupportRequest.fromMap('r1', <String, dynamic>{
        'customerId': 'u1',
        'name': 'أحمد',
        'phone': '771234567',
        'message': 'متى يصل الطلب؟',
        'status': 'in_progress',
      });
      expect(req.id, 'r1');
      expect(req.isInProgress, isTrue);
      expect(req.statusLabelAr, 'قيد المتابعة');
      expect(
        SupportRequestsService.buildStaffReplyMessage(req).contains('أحمد'),
        isTrue,
      );
    });
  });

  group('NotificationSettings', () {
    test('defaults have all auto WhatsApp toggles OFF and limit 1000', () {
      final now = DateTime.utc(2026, 5, 10);
      final s = NotificationSettings.defaults(now);
      expect(s.autoResetPinEnabled, isFalse);
      expect(s.autoOrderStatusEnabled, isFalse);
      expect(s.autoStaffAlertsEnabled, isFalse);
      expect(s.monthlyAutoWhatsappCount, 0);
      expect(s.monthlyAutoWhatsappLimit, 1000);
      expect(s.currentMonth, '2026-05');
      expect(s.canSendAuto('auto_reset_pin_enabled'), isFalse);
      expect(s.fallbackReason('auto_reset_pin_enabled'), 'disabled');
    });

    test('enforces monthly cap 1000 and resets count on month rollover', () {
      final now = DateTime.utc(2026, 5, 10);
      final capped = NotificationSettings.fromMap(<String, dynamic>{
        'auto_order_status_enabled': true,
        'monthlyAutoWhatsappCount': 1000,
        'monthlyAutoWhatsappLimit': 1000,
        'currentMonth': '2026-05',
      }, now: now);
      expect(capped.canSendAuto('auto_order_status_enabled'), isFalse);
      expect(capped.fallbackReason('auto_order_status_enabled'), 'quota_exceeded');

      final rolled = NotificationSettings.fromMap(<String, dynamic>{
        'auto_order_status_enabled': true,
        'monthlyAutoWhatsappCount': 1000,
        'monthlyAutoWhatsappLimit': 1000,
        'currentMonth': '2026-04',
      }, now: now);
      expect(rolled.monthlyAutoWhatsappCount, 0);
      expect(rolled.currentMonth, '2026-05');
      expect(rolled.canSendAuto('auto_order_status_enabled'), isTrue);
      expect(rolled.fallbackReason('auto_order_status_enabled'), '');
    });
  });

  group('PushService.mergeDeviceTokens', () {
    test('dedupes tokens, prioritizes newest, drops short tokens, caps at 5', () {
      final merged = PushService.mergeDeviceTokens(
        <String>[
          'tok_1111111111111111',
          'tok_2222222222222222',
          'short',
          'tok_2222222222222222',
          'tok_3333333333333333',
          'tok_4444444444444444',
          'tok_5555555555555555',
        ],
        'tok_6666666666666666',
      );
      expect(merged.length, 5);
      expect(merged.first, 'tok_6666666666666666');
      expect(merged.contains('short'), isFalse);
      expect(merged.toSet().length, 5);
    });
  });

  group('V14.9.4A-fix Order & Support extensions', () {
    test('SupportRequest parses optional orderId and orderNo', () {
      final req = SupportRequest.fromMap('r2', <String, dynamic>{
        'customerId': 'u1',
        'name': 'سالم',
        'phone': '770001122',
        'message': 'أين طلبي؟',
        'status': 'pending',
        'orderId': 'ord_123',
        'orderNo': 'YS26DE2-A001',
      });
      expect(req.orderId, 'ord_123');
      expect(req.orderNo, 'YS26DE2-A001');
    });

    test('Order.fromDoc parses courierPhone and enforces 24h expedite cooldown', () {
      final now = DateTime.now();
      final recent = Order.fromDoc('o1', <String, dynamic>{
        'orderNo': 'YS26DE2-A002',
        'userId': 'u1',
        'currency': 'sar',
        'exchangeRate': 1.0,
        'status': 'processing',
        'courierPhone': '777123456',
        'expediteRequestedAt': now.subtract(const Duration(hours: 2)),
        'createdAt': now.subtract(const Duration(days: 3)),
        'updatedAt': now,
      });
      expect(recent.courierPhone, '777123456');
      expect(recent.isExpediteCooldownActive, isTrue);
      expect(recent.canRequestExpedite, isFalse);

      final expired = Order.fromDoc('o2', <String, dynamic>{
        'orderNo': 'YS26DE2-A003',
        'userId': 'u1',
        'currency': 'sar',
        'exchangeRate': 1.0,
        'status': 'shipped',
        'expediteRequestedAt': now.subtract(const Duration(hours: 25)),
        'createdAt': now.subtract(const Duration(days: 5)),
        'updatedAt': now,
      });
      expect(expired.isExpediteCooldownActive, isFalse);
      expect(expired.canRequestExpedite, isTrue);
    });

    test('SmartSupportSheet.answerForTopic returns factual offline responses', () {
      final now = DateTime.now();
      final order = Order(
        id: 'o10',
        orderNo: 'YS26DE2-B010',
        userId: 'u1',
        currency: AppCurrency.sar,
        exchangeRate: 1.0,
        items: const <OrderItem>[],
        subtotalSar: 200,
        shippingFeeSar: 0,
        deliveryFeeSar: 10,
        discountSar: 0,
        totalSar: 211.22,
        totalLocal: 211.22,
        paidTotalLocal: 100,
        remainingLocal: 111.22,
        address: const Address(
          id: 'a1',
          city: 'تعز',
          district: 'القاهرة',
          line: 'شارع جمال',
          phone: '771234567',
          receiverName: 'محمد',
        ),
        status: OrderStatus.shipped,
        shippingStage: 'uae_transit',
        shippingStageNote: 'تأخر بسيط في التفتيش',
        timeline: <TimelineEvent>[
          TimelineEvent(status: OrderStatus.shipped, at: now, note: 'وصلت الإمارات'),
        ],
        createdAt: now.subtract(const Duration(days: 6)),
        updatedAt: now,
      );
      expect(SmartSupportSheet.answerForTopic('where', order), contains('الإمارات'));
      expect(SmartSupportSheet.answerForTopic('delay', order), contains('تأخر بسيط في التفتيش'));
      expect(SmartSupportSheet.answerForTopic('balance', order), contains('111.22'));
      expect(
        SmartSupportSheet.answerForTopic('track', order),
        'رابط التتبع يصدر فور شحن الطلب — تابع المراحل هنا',
      );
    });
  });
}
