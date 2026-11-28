import 'dart:math' as math;

import 'package:cloud_firestore/cloud_firestore.dart' hide Order;
import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';

import '../models/manager_ops.dart';
import '../models/order.dart';
import 'notification_service.dart';
import 'wallet_service.dart';

class ParsedBankMovement {
  final CardTxType type;
  final double amountUsd;
  final double feeUsd;
  final double amountYer;
  final String cardLast4;
  final String accountNo;
  final String timeLabel;
  final String summary;

  const ParsedBankMovement({
    required this.type,
    required this.amountUsd,
    this.feeUsd = 0,
    this.amountYer = 0,
    this.cardLast4 = '',
    this.accountNo = '',
    this.timeLabel = '',
    this.summary = '',
  });
}

class ParsedSheinInvoice {
  final String sheinOrderNo;
  final double paidSar;
  final double beforeDiscountSar;
  final double savingsSar;
  final String dateLabel;

  const ParsedSheinInvoice({
    this.sheinOrderNo = '',
    this.paidSar = 0,
    this.beforeDiscountSar = 0,
    this.savingsSar = 0,
    this.dateLabel = '',
  });
}

class ParsedWhatsAppTemplate {
  final DivisionSymbol divisionType;
  final String customerLabel;
  final int sectionPieces;
  final int orderTotalPieces;
  final int repeatCount;
  final String couponLabel;
  final double afterCouponSar;
  final String accountCode;
  final String cartUrl;
  final String sheinOrderNo;
  final String trackingNo;
  final double bankCommission;
  final String dateLabel;

  const ParsedWhatsAppTemplate({
    this.divisionType = DivisionSymbol.partA,
    this.customerLabel = '',
    this.sectionPieces = 1,
    this.orderTotalPieces = 1,
    this.repeatCount = 0,
    this.couponLabel = '',
    this.afterCouponSar = 0,
    this.accountCode = '',
    this.cartUrl = '',
    this.sheinOrderNo = '',
    this.trackingNo = '',
    this.bankCommission = 0,
    this.dateLabel = '',
  });
}

class ManagerOpsParser {
  ManagerOpsParser._();

  static String normalizeDigits(String raw) {
    const ar = '٠١٢٣٤٥٦٧٨٩';
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    final b = StringBuffer();
    for (int i = 0; i < raw.length; i++) {
      final ch = raw[i];
      final ia = ar.indexOf(ch);
      final ifa = fa.indexOf(ch);
      if (ia >= 0) {
        b.write(ia);
      } else if (ifa >= 0) {
        b.write(ifa);
      } else if (ch == '٫') {
        b.write('.');
      } else if (ch == '٬') {
        b.write(',');
      } else {
        b.write(ch);
      }
    }
    return b.toString();
  }

  static double _parseNum(String? raw) {
    if (raw == null) return 0;
    var clean = normalizeDigits(raw).trim();
    // إذا كانت الفاصلة العشرية مكتوبة بصيغة 54,27 أو 68,987.91
    if (clean.contains(',') && clean.contains('.')) {
      clean = clean.replaceAll(',', '');
    } else if (clean.contains(',') && !clean.contains('.')) {
      final parts = clean.split(',');
      if (parts.length == 2 && parts[1].length <= 2) {
        clean = '${parts[0]}.${parts[1]}';
      } else {
        clean = clean.replaceAll(',', '');
      }
    }
    return double.tryParse(clean) ?? 0;
  }

  /// يقرأ رسائل البنك وإشعارات تغذية البطاقة ورسائل الشراء والإيداع (حتى لو وُجدت عدة رسائل في صورة واحدة).
  static List<ParsedBankMovement> parseKuraimiMessages(String raw) {
    final text = normalizeDigits(raw);
    final out = <ParsedBankMovement>[];

    // 1) جميع عمليات الشراء من SHEIN.COM داخل النص/اللقطة
    final sheinRe = RegExp(
      r'تم\s+خصم\s+([0-9.,]+)\s*USD[\s\S]{0,140}?(?:SHEIN|shein)[^\n]*(?:بتاريخ\s*([0-9/: ]+))?',
      caseSensitive: false,
    );
    for (final m in sheinRe.allMatches(text)) {
      final usd = _parseNum(m.group(1));
      if (usd <= 0) continue;
      final dt = (m.group(2) ?? '').trim();
      out.add(ParsedBankMovement(
        type: CardTxType.sheinPurchase,
        amountUsd: usd,
        timeLabel: dt,
        summary: 'خصم شراء SHEIN.COM ($usd USD)',
      ));
    }

    // 2) رسالة SMS لتغذية البطاقة: "تم خصم 22,461.18 مقابل تغذية بطاقة 4588***"
    final topupSmsRe = RegExp(
      r'تم\s+خصم\s+([0-9.,]+)[\s\S]{0,60}?مقابل\s+تغذية\s+بطاقة\s*\*?([0-9]{3,6})\*?',
      caseSensitive: false,
    );
    for (final m in topupSmsRe.allMatches(text)) {
      final yer = _parseNum(m.group(1));
      final last4 = (m.group(2) ?? '').replaceAll('*', '');
      if (yer > 0) {
        out.add(ParsedBankMovement(
          type: CardTxType.topupBusiness,
          amountUsd: 0,
          amountYer: yer,
          cardLast4: last4,
          summary: 'تغذية بطاقة ***$last4 بمبلغ $yer YER',
        ));
      }
    }

    // 3) إشعار تغذية البطاقة الكامل من التطبيق (مثل 43.00 USD + 0.86 USD + 68,987.91 YER)
    if (text.contains('تغذية البطاقة') ||
        text.contains('رسوم تغذية') ||
        text.contains('بـعملة') ||
        text.contains('بعملة الحساب')) {
      final cardM = RegExp(r'\*{2,4}\s*([0-9]{4})|([0-9]{4})\s*\*{2,4}')
          .firstMatch(text);
      final last4 = cardM?.group(1) ?? cardM?.group(2) ?? '';
      final accM = RegExp(r'(?:من حساب|جاري|YER-)[^\d]*(\d{6,12})').firstMatch(text);
      final usdMatches = RegExp(r'([0-9.,]+)\s*USD', caseSensitive: false)
          .allMatches(text)
          .map((e) => _parseNum(e.group(1)))
          .where((v) => v > 0)
          .toList()
        ..sort();
      final yerM = RegExp(r'([0-9.,]+)\s*YER', caseSensitive: false).firstMatch(text);
      final yerVal = _parseNum(yerM?.group(1));

      double netUsd = 0;
      double feeUsd = 0;
      if (usdMatches.length >= 2) {
        feeUsd = usdMatches.first;
        // غالباً القائمة فيها fee، net، و total = net + fee
        for (final v in usdMatches) {
          if (v > feeUsd && (netUsd == 0 || v < usdMatches.last)) {
            netUsd = v;
          }
        }
        if (netUsd <= 0) netUsd = usdMatches[usdMatches.length - 1] - feeUsd;
      } else if (usdMatches.length == 1) {
        netUsd = usdMatches.first;
      }
      if (netUsd > 0 || yerVal > 0) {
        out.add(ParsedBankMovement(
          type: CardTxType.topupBusiness,
          amountUsd: netUsd,
          feeUsd: feeUsd,
          amountYer: yerVal,
          cardLast4: last4,
          accountNo: accM?.group(1) ?? '',
          summary: 'إشعار تغذية ***$last4: $netUsd USD ($yerVal YER)',
        ));
      }
    }

    // 4) إشعار إيداع/استرداد من البطاقة للحساب البنكي: "تم ايداع 4,694.76 من بطاقة 4588***"
    final depositRe = RegExp(
      r'تم\s+(?:ايداع|إيداع)\s+([0-9.,]+)\s+من\s+بطاقة\s*\*?([0-9]{3,6})\*?',
      caseSensitive: false,
    );
    for (final m in depositRe.allMatches(text)) {
      final yer = _parseNum(m.group(1));
      final last4 = (m.group(2) ?? '').replaceAll('*', '');
      if (yer > 0) {
        out.add(ParsedBankMovement(
          type: CardTxType.bankRefundDeposit,
          amountUsd: 0,
          amountYer: yer,
          cardLast4: last4,
          summary: 'إيداع من بطاقة ***$last4 للحساب: $yer YER',
        ));
      }
    }

    return out;
  }

  static ParsedSheinInvoice parseSheinInvoice(String raw) {
    final text = normalizeDigits(raw);
    final gshM = RegExp(r'\b(GSH[A-Z0-9]{6,})\b', caseSensitive: false)
        .firstMatch(text);
    final dateM =
        RegExp(r'(20\d{2}[/-]\d{1,2}[/-]\d{1,2})').firstMatch(text);

    double paid = 0;
    double subtotal = 0;
    final paidM = RegExp(r'(?:المجموع|الإجمالي المدفوع)[^\d]{0,16}([0-9.,]+)')
        .firstMatch(text);
    if (paidM != null) paid = _parseNum(paidM.group(1));

    final subM = RegExp(r'إجمالي المبلغ[^\d]{0,16}([0-9.,]+)').firstMatch(text);
    if (subM != null) subtotal = _parseNum(subM.group(1));

    final savings =
        (subtotal > paid && paid > 0) ? (subtotal - paid) : 0.0;

    return ParsedSheinInvoice(
      sheinOrderNo: (gshM?.group(1) ?? '').toUpperCase(),
      paidSar: paid,
      beforeDiscountSar: subtotal,
      savingsSar: savings,
      dateLabel: dateM?.group(1) ?? '',
    );
  }

  static ParsedWhatsAppTemplate parseWhatsAppTemplate(String raw) {
    final text = normalizeDigits(raw);
    DivisionSymbol div = DivisionSymbol.partA;
    if (text.contains('💢')) {
      div = DivisionSymbol.full;
    } else if (text.contains('🅰️')) {
      div = DivisionSymbol.partA;
    } else if (text.contains('🅱️')) {
      div = DivisionSymbol.partB;
    } else if (text.contains('©️')) {
      div = DivisionSymbol.partC;
    } else if (text.contains('🆎')) {
      div = DivisionSymbol.partD;
    } else if (text.contains('🆑')) {
      div = DivisionSymbol.partE;
    } else if (text.contains('♻️')) {
      div = DivisionSymbol.replacement;
    } else if (text.contains('🚫')) {
      div = DivisionSymbol.urgent;
    }

    final gshM =
        RegExp(r'\b(GSH[A-Z0-9]{6,})\b', caseSensitive: false).firstMatch(text);
    final urlM =
        RegExp(r'https?://[^\s]+', caseSensitive: false).firstMatch(text);
    final numsAfterPiece = RegExp(r'🔢[^\d\n]{0,6}(\d+)').allMatches(text).toList();
    int secPieces = 1;
    int totalPieces = 1;
    if (numsAfterPiece.isNotEmpty) {
      secPieces = int.tryParse(numsAfterPiece.first.group(1) ?? '') ?? 1;
      totalPieces = numsAfterPiece.length >= 2
          ? (int.tryParse(numsAfterPiece[1].group(1) ?? '') ?? secPieces)
          : secPieces;
    }
    final repM = RegExp(r'🔂[^\d\n]{0,6}(\d+)').firstMatch(text);
    final coupM = RegExp(r'🪙[^\d\n]{0,6}(\d+%?)').firstMatch(text);
    final priceM = RegExp(r'💰[^\d\n]{0,8}([0-9.,]+)').firstMatch(text);
    final commM = RegExp(r'💱[^\d\n]{0,8}([0-9.,]+)').firstMatch(text);
    final trackM = RegExp(r'(?:🟡|رقم التتبع)[^\d\n]*(\d{4,24})').firstMatch(text);
    final accM = RegExp(r'(?:👑|♕𐩢)[^\n]*?([YS]\.?[^\n`]+)', caseSensitive: false)
        .firstMatch(text);
    final dateM = RegExp(r'📆[^\n|]*\|\s*([^\n]+)').firstMatch(text);

    // اسم العميل بعد رمز القسم الأول
    String customer = '';
    final custM = RegExp(r'[💢🅰️🅱️©️🆎🆑♻️🚫]\s*\|?\s*([^|\n🔢🪙]+)').firstMatch(text);
    if (custM != null) {
      customer = (custM.group(1) ?? '').trim();
    }

    return ParsedWhatsAppTemplate(
      divisionType: div,
      customerLabel: customer,
      sectionPieces: secPieces,
      orderTotalPieces: totalPieces,
      repeatCount: int.tryParse(repM?.group(1) ?? '') ?? 0,
      couponLabel: (coupM?.group(1) ?? '').trim(),
      afterCouponSar: _parseNum(priceM?.group(1)),
      accountCode: (accM?.group(1) ?? '').replaceAll('`', '').trim(),
      cartUrl: (urlM?.group(0) ?? '').trim(),
      sheinOrderNo: (gshM?.group(1) ?? '').toUpperCase(),
      trackingNo: (trackM?.group(1) ?? '').trim(),
      bankCommission: _parseNum(commM?.group(1)),
      dateLabel: (dateM?.group(1) ?? '').trim(),
    );
  }

  /// توليد قالب التجهيز والتقسيم المعتمد لنسخه في جروبات الواتساب.
  static String buildDivisionWhatsAppText(SheinShipment s) {
    final buf = StringBuffer();
    buf.write('${s.divisionType.emoji}| ${s.customerLabel} ');
    buf.write('🔢|${s.sectionPieces}');
    if (s.couponLabel.isNotEmpty) buf.write(' 🪙|${s.couponLabel}');
    buf.write(' | 🔢 ${s.orderTotalPieces}');
    if (s.afterCouponSar > 0) {
      buf.write(' | 💰:${s.afterCouponSar.toStringAsFixed(2)}﷼');
    }
    if (s.repeatCount > 0) buf.write(' | 🔂:${s.repeatCount}');
    if (s.accountCode.isNotEmpty) {
      buf.write('\n\n👑 `${s.accountCode}`');
    }
    if (s.cartUrl.isNotEmpty) {
      buf.write('\n\n${s.cartUrl}');
    }
    return buf.toString();
  }

  /// توليد قالب الشحنة المعتمدة بعد الطلب/التتبع بنفس رموز المدير.
  static String buildOrderedWhatsAppText(SheinShipment s) {
    final buf = StringBuffer();
    buf.writeln('🟢 `${s.sheinOrderNo.isEmpty ? "—" : s.sheinOrderNo}`');
    buf.writeln();
    buf.writeln('🟡 رقم التتبع');
    if (s.trackingNo.isNotEmpty) buf.writeln(s.trackingNo);
    buf.writeln();
    buf.writeln('🔢 | ${s.sectionPieces}');
    if (s.shipmentDateLabel.isNotEmpty) {
      buf.writeln('\n📆 | ${s.shipmentDateLabel}');
    }
    if (s.bankCommission > 0) {
      buf.writeln('\n💱: ${s.bankCommission.toStringAsFixed(2)}');
    }
    if (s.accountCode.isNotEmpty) {
      buf.writeln('\n♕𐩢 | `${s.accountCode}`');
    }
    return buf.toString().trim();
  }
}

class ManagerOpsService extends GetxService {
  final _db = FirebaseFirestore.instance;
  final _auth = FirebaseAuth.instance;

  String get _email => _auth.currentUser?.email ?? 'المدير';

  CollectionReference<Map<String, dynamic>> get _cardsCol =>
      _db.collection('manager_cards');
  CollectionReference<Map<String, dynamic>> get _txCol =>
      _db.collection('manager_card_tx');
  CollectionReference<Map<String, dynamic>> get _couponsCol =>
      _db.collection('shein_account_coupons');
  CollectionReference<Map<String, dynamic>> get _shipmentsCol =>
      _db.collection('shein_shipments');
  CollectionReference<Map<String, dynamic>> get _sortingCol =>
      _db.collection('sorting_records');
  CollectionReference<Map<String, dynamic>> get _deliveryCol =>
      _db.collection('delivery_collections');
  CollectionReference<Map<String, dynamic>> get _deliveryNotesCol =>
      _db.collection('delivery_notes');
  CollectionReference<Map<String, dynamic>> get _staffAlertsCol =>
      _db.collection('staff_alerts');

  Stream<List<ManagerCard>> watchCards() => _cardsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => ManagerCard.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => a.createdAt.compareTo(b.createdAt));
        return list;
      });

  Stream<List<CardTransaction>> watchCardTransactions() =>
      _txCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => CardTransaction.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.occurredAt.compareTo(a.occurredAt));
        return list;
      });

  Stream<List<SheinCouponEntry>> watchCoupons() =>
      _couponsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => SheinCouponEntry.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.createdAt.compareTo(a.createdAt));
        return list;
      });

  Stream<List<SheinShipment>> watchShipments() =>
      _shipmentsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => SheinShipment.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
        return list;
      });

  Future<String> saveCard({
    String? id,
    required String label,
    required String last4,
    String accountNo = '',
    String regionKey = 'south',
    String note = '',
  }) async {
    final doc = id == null || id.isEmpty ? _cardsCol.doc() : _cardsCol.doc(id);
    await doc.set({
      'label': label.trim(),
      'last4': last4.trim(),
      'accountNo': accountNo.trim(),
      'regionKey': regionKey,
      'note': note.trim(),
      if (id == null || id.isEmpty) 'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
    return doc.id;
  }

  Future<void> addCardTransaction(CardTransaction tx) async {
    final doc = _txCol.doc();
    final map = tx.toMap();
    map['occurredAt'] = Timestamp.fromDate(tx.occurredAt);
    map['createdAt'] = FieldValue.serverTimestamp();
    map['createdBy'] = _email;
    await doc.set(map);
  }

  Future<void> deleteCardTransaction(String id) async {
    await _txCol.doc(id).delete();
  }

  Future<void> saveCoupon(SheinCouponEntry entry) async {
    final doc = entry.id.isEmpty ? _couponsCol.doc() : _couponsCol.doc(entry.id);
    final map = entry.toMap();
    if (entry.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['createdBy'] = entry.createdBy.isNotEmpty ? entry.createdBy : _email;
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
  }

  Future<void> toggleCouponActive(String id, bool active) async {
    await _couponsCol.doc(id).update({
      'active': active,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> deleteCoupon(String id) async {
    await _couponsCol.doc(id).delete();
  }

  Future<String> saveShipment(SheinShipment s, {bool syncOrders = true}) async {
    final doc = s.id.isEmpty ? _shipmentsCol.doc() : _shipmentsCol.doc(s.id);
    final map = s.toMap();
    if (s.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['createdBy'] = s.createdBy.isNotEmpty ? s.createdBy : _email;
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));

    if (syncOrders && s.linkedItems.isNotEmpty) {
      final orderIds = s.linkedItems
          .map((e) => e.orderId.trim())
          .where((e) => e.isNotEmpty)
          .toSet();
      if (orderIds.isNotEmpty) {
        await syncOrdersSlowestMilestoneForOrderIds(orderIds);
      }
    }
    return doc.id;
  }

  Future<int> updateShipmentMilestone({
    required SheinShipment shipment,
    required ShippingMilestone milestone,
    String statusStage = '',
    String trackingNo = '',
    String trackingImageUrl = '',
    String trackingDateLabel = '',
  }) async {
    final nextStage = statusStage.isNotEmpty
        ? statusStage
        : switch (milestone) {
            ShippingMilestone.preparing =>
              shipment.sheinOrderNo.isNotEmpty ? 'ordered' : 'division_prep',
            ShippingMilestone.saudiCustoms => 'saudi_received',
            ShippingMilestone.chinaWarehouse ||
            ShippingMilestone.uaeTransit =>
              'tracking',
            ShippingMilestone.yemenArrival ||
            ShippingMilestone.outForDelivery ||
            ShippingMilestone.delivered =>
              'saudi_received',
          };

    await _shipmentsCol.doc(shipment.id).update({
      'milestone': milestone.key,
      'statusStage': nextStage,
      if (trackingNo.trim().isNotEmpty) 'trackingNo': trackingNo.trim(),
      if (trackingImageUrl.trim().isNotEmpty)
        'trackingImageUrl': trackingImageUrl.trim(),
      if (trackingDateLabel.trim().isNotEmpty)
        'trackingDateLabel': trackingDateLabel.trim(),
      'updatedAt': FieldValue.serverTimestamp(),
    });

    final orderIds = shipment.linkedItems
        .map((e) => e.orderId.trim())
        .where((e) => e.isNotEmpty)
        .toSet();
    if (orderIds.isEmpty) return 0;
    return syncOrdersSlowestMilestoneForOrderIds(orderIds);
  }

  Future<void> deleteShipment(String id) async {
    await _shipmentsCol.doc(id).delete();
  }

  /// مزامنة مرحلة طلبات العملاء تلقائياً بناءً على "أبطأ قطعة متأخرة" عبر جميع الشحنات المرتبطة بالطلب.
  Future<int> syncOrdersSlowestMilestoneForOrderIds(Set<String> orderIds) async {
    if (orderIds.isEmpty) return 0;
    final snap = await _shipmentsCol.get();
    final allShipments = snap.docs
        .map((d) => SheinShipment.fromDoc(d.id, d.data()))
        .toList();

    int syncedCount = 0;
    for (final oid in orderIds) {
      final covering = allShipments
          .where((s) => s.linkedItems.any((it) => it.orderId == oid))
          .toList();
      if (covering.isEmpty) continue;

      // اختيار أبطأ شحنة (أقل stepIndex) بحيث لا يتقدم الطلب قبل آخر قطعة متأخرة!
      covering.sort(
          (a, b) => a.milestone.stepIndex.compareTo(b.milestone.stepIndex));
      final slowest = covering.first;
      final minMilestone = slowest.milestone;

      // عدّ تغطية القطع للأمان والوضوح
      final coveredIndices = <int>{};
      for (final s in covering) {
        for (final it in s.linkedItems) {
          if (it.orderId == oid) coveredIndices.add(it.itemIndex);
        }
      }

      try {
        final orderRef = _db.collection('orders').doc(oid);
        final orderDoc = await orderRef.get();
        if (!orderDoc.exists) continue;
        final o = Order.fromDoc(orderDoc.id, orderDoc.data()!);
        if (o.status == OrderStatus.cancelled) continue;

        final prevMilestone = o.milestone;
        final mappedStatus = minMilestone.mappedOrderStatus;
        final note = covering.length > 1
            ? 'تتبع أبطأ قسم (${covering.length} أقسام · ${coveredIndices.length}/${math.max(coveredIndices.length, o.items.length)} قطعة): ${minMilestone.labelAr}'
            : '${minMilestone.emoji} ${minMilestone.labelAr}';

        await orderRef.update({
          'shippingStage': minMilestone.key,
          'shippingStageNote': note,
          'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
          if (slowest.trackingNo.trim().isNotEmpty)
            'trackingNo': slowest.trackingNo.trim(),
          if (slowest.trackingImageUrl.trim().isNotEmpty)
            'trackingImageUrl': slowest.trackingImageUrl.trim(),
          'status': mappedStatus.key,
          'updatedAt': FieldValue.serverTimestamp(),
        });

        if (prevMilestone != minMilestone) {
          await orderRef.collection('events').add({
            'status': mappedStatus.key,
            'at': Timestamp.now(),
            'byName': _email,
            'note': note,
          });
          if (Get.isRegistered<NotificationService>()) {
            await Get.find<NotificationService>().pushUserNotification(
              targetUid: o.userId,
              title: 'تحديث شحنة الطلب ${o.orderNo}',
              body: note,
              type: 'shipping',
              orderId: o.id,
            );
          }
        }
        syncedCount++;
      } catch (_) {}
    }
    return syncedCount;
  }

  // ════════════════ المرحلة 6، 7، 8: الفرز والتجميع والناقص والتبليغ ════════════════

  Stream<List<SortingRecord>> watchSortingRecords() =>
      _sortingCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => SortingRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
        return list;
      });

  Future<void> assignShipmentToSorter({
    required SheinShipment shipment,
    required String sorterName,
  }) async {
    await _shipmentsCol.doc(shipment.id).update({
      'assignedSorterName': sorterName.trim(),
      'sortingStage': 'assigned',
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<String> saveSortingRecord(SortingRecord rec) async {
    final doc = rec.id.isEmpty ? _sortingCol.doc() : _sortingCol.doc(rec.id);
    final map = rec.toMap();
    if (rec.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));

    if (rec.shipmentId.isNotEmpty) {
      await _shipmentsCol.doc(rec.shipmentId).update({
        'sortingStage': rec.status == 'consolidated' || rec.status == 'ready_notify'
            ? 'consolidated'
            : 'sorted',
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    return doc.id;
  }

  Future<void> deleteSortingRecord(String id) async {
    await _sortingCol.doc(id).delete();
  }

  /// ترحيل جميع سجلات الفرز للطلب من المفرز إلى «تم التجهيز» بواسطة المُجمّع.
  Future<void> consolidateCustomerOrder({
    required String orderId,
    required List<SortingRecord> recordsForOrder,
  }) async {
    for (final r in recordsForOrder) {
      if (r.status == 'missing_reported') continue;
      await _sortingCol.doc(r.id).update({
        'status': 'ready_notify',
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    if (orderId.trim().isNotEmpty) {
      try {
        final orderRef = _db.collection('orders').doc(orderId);
        final doc = await orderRef.get();
        if (doc.exists) {
          final o = Order.fromDoc(doc.id, doc.data()!);
          if (!o.status.isTerminal &&
              o.milestone.stepIndex < ShippingMilestone.yemenArrival.stepIndex) {
            await orderRef.update({
              'shippingStage': ShippingMilestone.yemenArrival.key,
              'shippingStageNote': 'تم تجميع وتجهيز الطلب للتسليم في مقر الشركة',
              'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
              'status': OrderStatus.shipped.key,
              'updatedAt': FieldValue.serverTimestamp(),
            });
            await orderRef.collection('events').add({
              'status': OrderStatus.shipped.key,
              'at': Timestamp.now(),
              'byName': _email,
              'note': '🧺 تم فرز وتجميع أقسام الطلب في كيس واحد — جاهز للتسليم',
            });
          }
        }
      } catch (_) {}
    }
  }

  /// إبلاغ المُجمّع عن قطعة ناقصة -> تنبيه فوري لخدمة العملاء والمحاسب.
  Future<void> reportMissingSortingItem(SortingRecord rec) async {
    await saveSortingRecord(rec);
    try {
      await _db.collection('staff_alerts').add({
        'target': 'accounting',
        'orderId': rec.orderId,
        'orderNo': rec.orderNo,
        'title': 'قطعة ناقصة في طلب ${rec.orderNo}',
        'body': '${rec.description.isNotEmpty ? rec.description : rec.productCode} — ${rec.missingReason}',
        'createdAt': FieldValue.serverTimestamp(),
        'read': false,
      });
    } catch (_) {}
  }

  /// خصم قيمة القطعة الناقصة لصالح العميل (المحاسب / المدير) وإضافتها لمحفظته.
  Future<void> deductMissingItemForCustomer(SortingRecord rec) async {
    final amountSar = rec.unitPriceSar * (rec.qty > 0 ? rec.qty : 1);
    if (amountSar <= 0) return;

    String targetUid = rec.userId.trim();
    double rate = 140.0;
    if (rec.orderId.trim().isNotEmpty) {
      final orderRef = _db.collection('orders').doc(rec.orderId.trim());
      final snap = await orderRef.get();
      if (snap.exists) {
        final o = Order.fromDoc(snap.id, snap.data()!);
        if (targetUid.isEmpty) targetUid = o.userId;
        if (o.exchangeRate > 0) rate = o.exchangeRate;
        final amountLocal = amountSar * rate;
        final newRem = (o.remainingLocal - amountLocal).clamp(0.0, 999999999.0);
        await orderRef.update({
          'refundedTotalSar': o.refundedTotalSar + amountSar,
          'remainingLocal': newRem,
          'updatedAt': FieldValue.serverTimestamp(),
        });
        await orderRef.collection('events').add({
          'status': o.status.key,
          'at': Timestamp.now(),
          'byName': _email,
          'note': 'خصم قيمة قطعة ناقصة: ${rec.description} (${amountSar.toStringAsFixed(2)} ر.س) وإضافتها لرصيد العميل',
        });
      }
    }

    if (targetUid.isNotEmpty && Get.isRegistered<WalletService>()) {
      await Get.find<WalletService>().credit(
        uid: targetUid,
        amountSar: amountSar,
        amountLocal: amountSar * rate,
        note: 'تعويض قطعة ناقصة — طلب ${rec.orderNo}: ${rec.description}',
      );
    }

    if (targetUid.isNotEmpty && Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: targetUid,
        title: 'خصم قيمة قطعة ناقصة — ${rec.orderNo}',
        body: 'تمت إضافة ${amountSar.toStringAsFixed(2)} ر.س لمحفظتك عن القطعة الناقصة (${rec.description}).',
        type: 'refund',
        orderId: rec.orderId,
      );
    }

    await _sortingCol.doc(rec.id).update({
      'missingRefundedSar': amountSar,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  /// تبليغ العميل من خدمة العملاء بأن طلبه جاهز للتسليم.
  Future<void> markOrderReadyAndNotified({
    required String orderId,
    required String orderNo,
    required String userId,
    required List<SortingRecord> recordsForOrder,
    String customNote = '',
  }) async {
    for (final r in recordsForOrder) {
      await _sortingCol.doc(r.id).update({
        'customerNotified': true,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    if (userId.trim().isNotEmpty && Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: userId.trim(),
        title: 'طلبك $orderNo جاهز للتسليم 🟢',
        body: customNote.trim().isNotEmpty
            ? customNote.trim()
            : 'تم تجهيز طلبك بالكامل وهو جاهز الآن للاستلام أو التوصيل.',
        type: 'order',
        orderId: orderId,
      );
    }
    if (orderId.trim().isNotEmpty) {
      try {
        await _db.collection('orders').doc(orderId).collection('events').add({
          'status': OrderStatus.shipped.key,
          'at': Timestamp.now(),
          'byName': _email,
          'note': '📣 تم تبليغ العميل بجاهزية الطلب للتسليم',
        });
      } catch (_) {}
    }
  }

  // ════════════════ المرحلة 9: تم التوصيل وكشف تحصيل المندوب ════════════════

  Stream<List<DeliveryCollectionRecord>> watchDeliveryCollections() =>
      _deliveryCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => DeliveryCollectionRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.deliveredAt.compareTo(a.deliveredAt));
        return list;
      });

  Future<void> saveDeliveryCollection(DeliveryCollectionRecord rec) async {
    final doc = rec.id.isEmpty ? _deliveryCol.doc() : _deliveryCol.doc(rec.id);
    final map = rec.toMap();
    map['deliveredAt'] = Timestamp.fromDate(rec.deliveredAt);
    map['createdAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));

    if (rec.orderId.trim().isNotEmpty) {
      try {
        final orderRef = _db.collection('orders').doc(rec.orderId.trim());
        await orderRef.update({
          'status': OrderStatus.delivered.key,
          'shippingStage': ShippingMilestone.delivered.key,
          'courierName': rec.courierName,
          if (rec.receiptImageUrl.isNotEmpty) 'proofImageUrl': rec.receiptImageUrl,
          if (rec.signatureUrl.isNotEmpty) 'customerSignatureUrl': rec.signatureUrl,
          if (rec.signatureUrl.isNotEmpty) 'deliverySigned': true,
          'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
        await orderRef.collection('events').add({
          'status': OrderStatus.delivered.key,
          'at': Timestamp.now(),
          'byName': rec.courierName.isNotEmpty ? rec.courierName : _email,
          'note':
              '✅ تم التوصيل والتحصيل (${rec.method == "cash" ? "نقدي" : "حوالة"}: ${rec.collectedAmount.toStringAsFixed(0)})',
        });
      } catch (_) {}
    }
  }

  Future<void> approveDeliveryCollection(String id, bool approved) async {
    await _deliveryCol.doc(id).update({
      'accountingApproved': approved,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  // ════════════════ المرحلة 3: تعليق الشحنات، ملاحظات التوصيل، التنبيهات ════════════════

  Future<void> toggleShipmentHold({
    required SheinShipment shipment,
    required bool hold,
    String reason = '',
  }) async {
    final now = DateTime.now();
    final dateStr = '${now.day}/${now.month}/${now.year}';
    await _shipmentsCol.doc(shipment.id).update({
      'isHeld': hold,
      'holdReason': hold ? reason.trim() : '',
      'holdDateLabel': hold ? dateStr : '',
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> toggleShipmentUrgentYemen({
    required SheinShipment shipment,
    required bool urgent,
  }) async {
    await _shipmentsCol.doc(shipment.id).update({
      'isUrgentYemen': urgent,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Stream<List<DeliveryNoteRecord>> watchDeliveryNotes() =>
      _deliveryNotesCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => DeliveryNoteRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
        return list;
      });

  Future<void> saveDeliveryNote(DeliveryNoteRecord rec) async {
    final doc =
        rec.id.isEmpty ? _deliveryNotesCol.doc() : _deliveryNotesCol.doc(rec.id);
    final map = rec.toMap();
    if (rec.id.isEmpty) {
      map['createdAt'] = FieldValue.serverTimestamp();
      if ((map['createdBy'] ?? '').toString().isEmpty) {
        map['createdBy'] = _email;
      }
    }
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
  }

  Future<void> toggleDeliveryNoteConfirmed(String id, bool confirmed) async {
    await _deliveryNotesCol.doc(id).update({
      'confirmed': confirmed,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> deleteDeliveryNote(String id) async {
    await _deliveryNotesCol.doc(id).delete();
  }

  Stream<List<StaffAlertRecord>> watchStaffAlerts() =>
      _staffAlertsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => StaffAlertRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.createdAt.compareTo(a.createdAt));
        return list;
      });

  Future<void> markStaffAlertRead(String id) async {
    await _staffAlertsCol.doc(id).update({'read': true, 'seen': true});
  }

}
