import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/models/manager_ops.dart';
import '../../core/services/manager_ops_service.dart';
import '../../core/services/settings_service.dart';
import '../../core/theme/app_theme.dart';
import 'role_guard.dart';

/// دفتر البطاقة والتغذية والمشتريات والمسحوبات الشخصية وسدادها + صافي الربح (للمدير فقط).
class ManagerFinanceTab extends StatefulWidget {
  const ManagerFinanceTab({super.key});

  @override
  State<ManagerFinanceTab> createState() => _ManagerFinanceTabState();
}

class _ManagerFinanceTabState extends State<ManagerFinanceTab> {
  late final ManagerOpsService _ops = Get.isRegistered<ManagerOpsService>()
      ? Get.find<ManagerOpsService>()
      : Get.put(ManagerOpsService(), permanent: true);

  String _selectedCardId = 'all';
  String _typeFilter = 'all';

  String _fmtNum(double v, [int dec = 2]) =>
      v == v.roundToDouble() && dec == 0
          ? v.toStringAsFixed(0)
          : v.toStringAsFixed(dec);

  String _fmtDate(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')} '
      '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    final settings = Get.isRegistered<SettingsService>()
        ? Get.find<SettingsService>().settings.value
        : null;
    final defaultUsdNorth = settings?.usdRateNorth ?? 533.0;
    final defaultUsdSouth = settings?.usdRateSouth ?? 1570.0;
    final sarPerUsd = settings?.sarPerUsd ?? 3.75;

    return RoleGuard(
      allow: const ['manager'],
      child: StreamBuilder<List<ManagerCard>>(
        stream: _ops.watchCards(),
        builder: (context, cardSnap) {
          final cards = cardSnap.data ?? const <ManagerCard>[];
          return StreamBuilder<List<CardTransaction>>(
            stream: _ops.watchCardTransactions(),
            builder: (context, txSnap) {
              if (txSnap.hasError) {
                return Center(
                  child: Text('تعذر تحميل دفتر البطاقة: ${txSnap.error}',
                      style: TextStyle(color: T.danger, fontSize: 12)),
                );
              }
              final allTxs = txSnap.data ?? const <CardTransaction>[];
              return StreamBuilder<List<SheinShipment>>(
                stream: _ops.watchShipments(),
                builder: (context, shipSnap) {
                  final allShipments =
                      shipSnap.data ?? const <SheinShipment>[];

                  final selectedCard = cards.cast<ManagerCard?>().firstWhere(
                        (c) => c?.id == _selectedCardId,
                        orElse: () => null,
                      );

                  final cardTxs = _selectedCardId == 'all'
                      ? allTxs
                      : allTxs
                          .where((t) => t.cardId == _selectedCardId)
                          .toList();

                  final filteredTxs = _typeFilter == 'all'
                      ? cardTxs
                      : cardTxs.where((t) {
                          if (_typeFilter == 'topup') return t.type.isTopup;
                          if (_typeFilter == 'personal') {
                            return t.type == CardTxType.personalWithdrawal ||
                                t.type == CardTxType.topupPersonalRepay ||
                                t.type == CardTxType.personalBankDeposit ||
                                t.countsAsPersonalDebt;
                          }
                          return t.type.key == _typeFilter;
                        }).toList();

                  // حسابات البطاقة الدقيقة
                  double cardBalanceUsd = 0;
                  double topupUsdTotal = 0;
                  double topupYerTotal = 0;
                  double topupFeesUsd = 0;
                  double sheinSpendUsd = 0;
                  double bankCommTotal = 0;
                  double bankRefundYer = 0;
                  double personalDebtUsd = 0;
                  double personalDebtYer = 0;
                  double personalRepayUsd = 0;
                  double personalRepayYer = 0;

                  for (final t in cardTxs) {
                    cardBalanceUsd += t.netCardUsdDelta;
                    if (t.type.isTopup) {
                      topupUsdTotal += t.amountUsd;
                      topupYerTotal += t.amountYer;
                      topupFeesUsd += t.feeUsd;
                    } else if (t.type == CardTxType.sheinPurchase) {
                      sheinSpendUsd += t.amountUsd;
                      bankCommTotal += t.bankCommission;
                    } else if (t.type == CardTxType.bankRefundDeposit) {
                      bankRefundYer += t.amountYer;
                    }
                  }

                  final fallbackRateUsdToYer =
                      (selectedCard?.regionKey == 'north')
                          ? defaultUsdNorth
                          : defaultUsdSouth;
                  final avgRateYerPerUsd =
                      (topupUsdTotal > 0 && topupYerTotal > 0)
                          ? (topupYerTotal / topupUsdTotal)
                          : fallbackRateUsdToYer;

                  for (final t in cardTxs) {
                    final txRate = t.computedRateYerPerUsd > 0
                        ? t.computedRateYerPerUsd
                        : avgRateYerPerUsd;
                    final effUsd = t.amountUsd > 0
                        ? t.amountUsd
                        : (t.amountYer > 0 && txRate > 0
                            ? t.amountYer / txRate
                            : 0.0);
                    final effYer = t.amountYer > 0
                        ? t.amountYer
                        : (t.amountUsd > 0 ? t.amountUsd * txRate : 0.0);

                    if (t.type.isPersonalDebtIncrease ||
                        (t.type == CardTxType.bankRefundDeposit &&
                            t.countsAsPersonalDebt)) {
                      personalDebtUsd += effUsd;
                      personalDebtYer += effYer;
                    } else if (t.type.isPersonalRepayment) {
                      personalRepayUsd += effUsd;
                      personalRepayYer += effYer;
                    }
                  }

                  final netPersonalUsd = personalDebtUsd - personalRepayUsd;
                  final netPersonalYer = personalDebtYer - personalRepayYer;

                  // صافي ربح الشحنات المسجلة (بالريال اليمني الخاص بالبطاقة)
                  final sarToYer = avgRateYerPerUsd /
                      (sarPerUsd > 0 ? sarPerUsd : 3.75);
                  final relevantShipments = _selectedCardId == 'all'
                      ? allShipments
                      : allShipments
                          .where((s) =>
                              s.cardId.isEmpty || s.cardId == _selectedCardId)
                          .toList();
                  double shipmentsRevenueYer = 0;
                  double shipmentsCostYer = 0;
                  double shipmentsProfitYer = 0;
                  for (final s in relevantShipments) {
                    if (s.effectiveRevenueSar <= 0 &&
                        s.cardChargedUsd <= 0) {
                      continue;
                    }
                    shipmentsRevenueYer += s.effectiveRevenueSar * sarToYer;
                    shipmentsCostYer += s.cardCostYer(avgRateYerPerUsd) +
                        (s.bankCommission * sarToYer) +
                        s.shippingCostYer;
                    shipmentsProfitYer += s.netProfitYer(
                      sarToYer: sarToYer,
                      fallbackUsdToYer: avgRateYerPerUsd,
                    );
                  }

                  return ListView(
                    padding: const EdgeInsets.all(14),
                    children: [
                      // شريط اختيار البطاقة + أزرار الإجراءات
                      _cardSelectorBar(cards),
                      const SizedBox(height: 12),

                      // أزرار سريعة للمدير
                      Row(
                        children: [
                          Expanded(
                            child: FilledButton.icon(
                              onPressed: () => _openAddTxDialog(
                                context,
                                cards: cards,
                                shipments: allShipments,
                                avgRateYerPerUsd: avgRateYerPerUsd,
                              ),
                              icon: const Icon(Icons.add_card_outlined,
                                  size: 18),
                              label: const Text(
                                  'إضافة حركة / سحب / سداد (صورة أو نص)',
                                  style: TextStyle(fontSize: 11.5)),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // بطاقات KPI الرئيسية للبطاقة
                      Wrap(
                        spacing: 10,
                        runSpacing: 10,
                        children: [
                          _KpiBox(
                            title: 'رصيد البطاقة المتبقي',
                            value: '${_fmtNum(cardBalanceUsd)} USD',
                            sub:
                                '≈ ${_fmtNum(cardBalanceUsd * avgRateYerPerUsd, 0)} YER',
                            color: cardBalanceUsd >= 0
                                ? AppColors.success
                                : AppColors.danger,
                            icon: Icons.credit_card_outlined,
                          ),
                          _KpiBox(
                            title: 'تكلفة 1\$ الفعلية بالبطاقة',
                            value: '${_fmtNum(avgRateYerPerUsd)} YER',
                            sub: topupFeesUsd > 0
                                ? 'شامل رسوم تغذية ${_fmtNum(topupFeesUsd)}\$'
                                : 'حسب إشعارات التغذية',
                            color: T.primary,
                            icon: Icons.currency_exchange,
                          ),
                          _KpiBox(
                            title: 'إجمالي تغذية البطاقة',
                            value: '${_fmtNum(topupUsdTotal)} USD',
                            sub: '${_fmtNum(topupYerTotal, 0)} YER',
                            color: const Color(0xFF0E7490),
                            icon: Icons.arrow_downward,
                          ),
                          _KpiBox(
                            title: 'مشتريات SHEIN.COM',
                            value: '${_fmtNum(sheinSpendUsd)} USD',
                            sub: bankCommTotal > 0
                                ? 'عمولة بنك 💱 ${_fmtNum(bankCommTotal)}'
                                : 'الخصم الفعلي من البطاقة',
                            color: const Color(0xFF6B21A8),
                            icon: Icons.shopping_bag_outlined,
                          ),
                          _KpiBox(
                            title: 'صافي ربح الشحنات المسجّلة',
                            value: '${_fmtNum(shipmentsProfitYer, 0)} YER',
                            sub: shipmentsProfitYer != 0
                                ? '≈ ${_fmtNum(shipmentsProfitYer / avgRateYerPerUsd)} USD · من ${relevantShipments.length} شحنة'
                                : 'اربط الشحنات لاحتساب الربح',
                            color: shipmentsProfitYer >= 0
                                ? AppColors.success
                                : AppColors.danger,
                            icon: Icons.trending_up,
                          ),
                          if (bankRefundYer > 0)
                            _KpiBox(
                              title: 'مسترد/مودع من البطاقة',
                              value: '${_fmtNum(bankRefundYer, 0)} YER',
                              sub: 'إيداعات للحساب البنكي',
                              color: const Color(0xFFB26A00),
                              icon: Icons.account_balance_outlined,
                            ),
                        ],
                      ),

                      if (shipmentsRevenueYer > 0 || shipmentsCostYer > 0) ...[
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: T.card,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: T.border),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  'تحصيل الشحنات: ${_fmtNum(shipmentsRevenueYer, 0)} YER  |  '
                                  'التكلفة + العمولة والشحن: ${_fmtNum(shipmentsCostYer, 0)} YER',
                                  style: TextStyle(fontSize: 11, color: T.muted),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],

                      const SizedBox(height: 12),

                      // صندوق التسوية الشخصية للمدير (عليه / له / الصافي)
                      _personalSettlementCard(
                        debtUsd: personalDebtUsd,
                        debtYer: personalDebtYer,
                        repayUsd: personalRepayUsd,
                        repayYer: personalRepayYer,
                        netUsd: netPersonalUsd,
                        netYer: netPersonalYer,
                      ),

                      const SizedBox(height: 14),

                      // فلاتر سجل الحركات
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            _filterChip('all', 'الكل (${cardTxs.length})'),
                            _filterChip('topup', 'التغذية (+)'),
                            _filterChip('shein_purchase', 'شراء SHEIN'),
                            _filterChip('personal', 'الشخصي والسداد'),
                            _filterChip('bank_refund_deposit', 'إيداع للحساب'),
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),

                      if (filteredTxs.isEmpty)
                        Container(
                          padding: const EdgeInsets.all(24),
                          decoration: BoxDecoration(
                            color: T.card,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: T.border),
                          ),
                          child: Column(
                            children: [
                              Icon(Icons.receipt_long_outlined,
                                  size: 38, color: T.muted),
                              const SizedBox(height: 8),
                              Text('لا توجد حركات مسجلة بعد',
                                  style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w800,
                                      color: T.text)),
                              const SizedBox(height: 4),
                              Text(
                                'اضغط «إضافة حركة» لرفع صورة تغذية البطاقة أو لصق رسالة البنك SMS أو تسجيل سحب/سداد شخصي.',
                                textAlign: TextAlign.center,
                                style: TextStyle(fontSize: 11, color: T.muted),
                              ),
                            ],
                          ),
                        )
                      else
                        ...filteredTxs
                            .map((t) => _txCard(context, t, cards, avgRateYerPerUsd)),
                    ],
                  );
                },
              );
            },
          );
        },
      ),
    );
  }

  Widget _cardSelectorBar(List<ManagerCard> cards) {
    final validIds = {'all', ...cards.map((c) => c.id)};
    final value = validIds.contains(_selectedCardId) ? _selectedCardId : 'all';
    return Row(
      children: [
        Expanded(
          child: DropdownButtonFormField<String>(
            value: value,
            isExpanded: true,
            decoration: const InputDecoration(
              labelText: 'بطاقة الدفع / الحساب',
              prefixIcon: Icon(Icons.credit_card, size: 18),
              isDense: true,
            ),
            items: [
              const DropdownMenuItem(
                value: 'all',
                child: Text('جميع البطاقات والحسابات',
                    style: TextStyle(fontSize: 12)),
              ),
              ...cards.map((c) => DropdownMenuItem(
                    value: c.id,
                    child: Text(c.displayTitle,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12)),
                  )),
            ],
            onChanged: (v) {
              if (v != null) setState(() => _selectedCardId = v);
            },
          ),
        ),
        const SizedBox(width: 8),
        OutlinedButton.icon(
          onPressed: () => _openAddCardDialog(context),
          icon: const Icon(Icons.add, size: 16),
          label: const Text('بطاقة', style: TextStyle(fontSize: 11.5)),
        ),
      ],
    );
  }

  Widget _personalSettlementCard({
    required double debtUsd,
    required double debtYer,
    required double repayUsd,
    required double repayYer,
    required double netUsd,
    required double netYer,
  }) {
    final isClear = netUsd.abs() < 0.05 && netYer.abs() < 50;
    final managerOwes = netUsd > 0.05 || netYer > 50;
    final netColor = isClear
        ? AppColors.success
        : (managerOwes ? AppColors.danger : const Color(0xFF0E7490));
    final netLabel = isClear
        ? 'الحساب الشخصي مسدّد بالكامل ✓'
        : (managerOwes
            ? 'متبقي عليك سداده للبطاقة'
            : 'فائض تمويل شخصي لك في البطاقة');

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: netColor.withOpacity(.4)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.account_balance_wallet_outlined,
                  size: 18, color: netColor),
              const SizedBox(width: 6),
              Text('التسوية الشخصية للمدير (المسحوبات والسداد)',
                  style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w900,
                      color: T.text)),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: _miniStat(
                  'عليه (مسحوبات شخصية)',
                  '${_fmtNum(debtUsd)} USD',
                  '${_fmtNum(debtYer, 0)} YER',
                  AppColors.danger,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _miniStat(
                  'له (سداد/إيداع وإعادة شحن)',
                  '${_fmtNum(repayUsd)} USD',
                  '${_fmtNum(repayYer, 0)} YER',
                  AppColors.success,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _miniStat(
                  netLabel,
                  '${_fmtNum(netUsd.abs())} USD',
                  '${_fmtNum(netYer.abs(), 0)} YER',
                  netColor,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _miniStat(String title, String primary, String secondary, Color c) =>
      Container(
        padding: const EdgeInsets.all(9),
        decoration: BoxDecoration(
          color: c.withOpacity(.08),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                    fontSize: 9.5, fontWeight: FontWeight.w700, color: c)),
            const SizedBox(height: 4),
            Text(primary,
                style: TextStyle(
                    fontSize: 12, fontWeight: FontWeight.w900, color: c)),
            Text(secondary,
                style: TextStyle(fontSize: 9.5, color: T.muted)),
          ],
        ),
      );

  Widget _filterChip(String key, String label) {
    final active = _typeFilter == key;
    return Padding(
      padding: const EdgeInsets.only(left: 6),
      child: ChoiceChip(
        selected: active,
        label: Text(label, style: const TextStyle(fontSize: 11)),
        onSelected: (_) => setState(() => _typeFilter = key),
      ),
    );
  }

  Widget _txCard(
    BuildContext context,
    CardTransaction t,
    List<ManagerCard> cards,
    double fallbackRate,
  ) {
    final card = cards.cast<ManagerCard?>().firstWhere(
          (c) => c?.id == t.cardId,
          orElse: () => null,
        );
    final c = Color(t.type.colorValue);
    final sign = t.type.cardUsdSign > 0
        ? '+'
        : (t.type.cardUsdSign < 0 ? '-' : '');
    final rate = t.computedRateYerPerUsd > 0
        ? t.computedRateYerPerUsd
        : fallbackRate;
    final yerShow = t.amountYer > 0
        ? t.amountYer
        : (t.amountUsd > 0 ? t.amountUsd * rate : 0.0);

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: c.withOpacity(.14),
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Text(t.type.shortAr,
                      style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w800,
                          color: c)),
                ),
                const SizedBox(width: 6),
                if (card != null)
                  Text(card.displayTitle,
                      style: TextStyle(fontSize: 11, color: T.muted)),
                const Spacer(),
                Text(
                  t.amountUsd > 0
                      ? '$sign${_fmtNum(t.amountUsd)} USD'
                      : '${_fmtNum(yerShow, 0)} YER',
                  style: TextStyle(
                      fontSize: 13.5, fontWeight: FontWeight.w900, color: c),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'التاريخ: ${_fmtDate(t.occurredAt)}'
              '${yerShow > 0 ? ' · يعادل ${_fmtNum(yerShow, 0)} YER' : ''}'
              '${t.feeUsd > 0 ? ' · رسوم تغذية ${_fmtNum(t.feeUsd)} USD' : ''}'
              '${t.computedRateYerPerUsd > 0 ? ' · صرف ${_fmtNum(t.computedRateYerPerUsd)} YER/\$' : ''}',
              style: TextStyle(fontSize: 11, color: T.muted, height: 1.4),
            ),
            if (t.sheinOrderNo.isNotEmpty ||
                t.accountCode.isNotEmpty ||
                t.bankCommission > 0 ||
                t.countsAsPersonalDebt)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    if (t.sheinOrderNo.isNotEmpty)
                      _tag('🟢 ${t.sheinOrderNo}', T.primary),
                    if (t.accountCode.isNotEmpty)
                      _tag('👑 ${t.accountCode}', T.text),
                    if (t.bankCommission > 0)
                      _tag('💱 عمولة بنك ${_fmtNum(t.bankCommission)}',
                          const Color(0xFFB26A00)),
                    if (t.countsAsPersonalDebt)
                      _tag('مسحوب شخصي على المدير', AppColors.danger),
                  ],
                ),
              ),
            if (t.note.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(t.note,
                    style: TextStyle(fontSize: 11, color: T.text)),
              ),
            const SizedBox(height: 6),
            Row(
              children: [
                if (t.proofImageUrl.isNotEmpty)
                  OutlinedButton.icon(
                    onPressed: () => _zoomImage(
                        context, t.proofImageUrl, t.type.labelAr),
                    icon: const Icon(Icons.zoom_in, size: 15),
                    label: const Text('عرض الإشعار بدقة عالية',
                        style: TextStyle(fontSize: 11)),
                  ),
                const Spacer(),
                IconButton(
                  tooltip: 'حذف الحركة',
                  icon: Icon(Icons.delete_outline,
                      size: 18, color: AppColors.danger),
                  onPressed: () async {
                    final ok = await showDialog<bool>(
                      context: context,
                      builder: (dctx) => AlertDialog(
                        title: const Text('حذف الحركة'),
                        content: const Text(
                            'هل تريد حذف هذه الحركة من دفتر البطاقة؟'),
                        actions: [
                          TextButton(
                              onPressed: () => Navigator.pop(dctx, false),
                              child: const Text('إلغاء')),
                          FilledButton(
                              onPressed: () => Navigator.pop(dctx, true),
                              child: const Text('حذف')),
                        ],
                      ),
                    );
                    if (ok == true) {
                      await _ops.deleteCardTransaction(t.id);
                    }
                  },
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _tag(String txt, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(
          color: c.withOpacity(.1),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(txt,
            style: TextStyle(
                fontSize: 10, fontWeight: FontWeight.w700, color: c)),
      );

  Future<void> _openAddCardDialog(BuildContext context) async {
    final labelCtrl = TextEditingController(text: 'ماستركارد الكريمي');
    final last4Ctrl = TextEditingController(text: '4588');
    final accCtrl = TextEditingController(text: '3055509637');
    String region = 'south';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('إضافة بطاقة دفع'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: labelCtrl,
                  decoration: const InputDecoration(labelText: 'اسم البطاقة'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: last4Ctrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                      labelText: 'آخر 4 أرقام (مثال: 4588)'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: accCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                      labelText: 'رقم الحساب المغذّي (مثال: 3055509637)'),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  value: region,
                  decoration: const InputDecoration(
                      labelText: 'منطقة عملة الحساب المغذي'),
                  items: const [
                    DropdownMenuItem(
                        value: 'south',
                        child: Text('يمني تعز / جنوب (≈1600/دولار)')),
                    DropdownMenuItem(
                        value: 'north',
                        child: Text('يمني صنعاء / شمال (≈533/دولار)')),
                  ],
                  onChanged: (v) {
                    if (v != null) setS(() => region = v);
                  },
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('إلغاء')),
            FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('حفظ البطاقة')),
          ],
        ),
      ),
    );
    if (ok == true) {
      final id = await _ops.saveCard(
        label: labelCtrl.text,
        last4: last4Ctrl.text,
        accountNo: accCtrl.text,
        regionKey: region,
      );
      if (mounted) setState(() => _selectedCardId = id);
    }
  }

  Future<void> _openAddTxDialog(
    BuildContext context, {
    required List<ManagerCard> cards,
    required List<SheinShipment> shipments,
    required double avgRateYerPerUsd,
  }) async {
    String cardId = cards.isNotEmpty
        ? (_selectedCardId != 'all' ? _selectedCardId : cards.first.id)
        : '';
    CardTxType type = CardTxType.topupBusiness;
    final rawCtrl = TextEditingController();
    final usdCtrl = TextEditingController();
    final feeCtrl = TextEditingController();
    final yerCtrl = TextEditingController();
    final commCtrl = TextEditingController();
    final gshCtrl = TextEditingController();
    final accCodeCtrl = TextEditingController();
    final noteCtrl = TextEditingController();
    String selectedShipmentId = '';
    String proofDataUrl = '';
    bool countsAsPersonal = false;
    bool busyOcr = false;
    bool saving = false;
    List<ParsedBankMovement> batchMovements = const [];

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) {
          void applyTextParse(String text) {
            final parsed = ManagerOpsParser.parseKuraimiMessages(text);
            if (parsed.isEmpty) {
              Get.snackbar('تنبيه',
                  'لم يتم التقاط أرقام واضحة تلقائياً — يمكنك الإدخال يدوياً');
              return;
            }
            if (parsed.length > 1) {
              setS(() {
                batchMovements = parsed;
              });
              return;
            }
            final m = parsed.first;
            setS(() {
              batchMovements = const [];
              type = m.type;
              if (m.amountUsd > 0) usdCtrl.text = m.amountUsd.toStringAsFixed(2);
              if (m.feeUsd > 0) feeCtrl.text = m.feeUsd.toStringAsFixed(2);
              if (m.amountYer > 0) yerCtrl.text = m.amountYer.toStringAsFixed(2);
              if (m.amountUsd == 0 && m.amountYer > 0 && avgRateYerPerUsd > 0) {
                usdCtrl.text =
                    (m.amountYer / avgRateYerPerUsd).toStringAsFixed(2);
              }
              if (m.cardLast4.isNotEmpty) {
                final found = cards.cast<ManagerCard?>().firstWhere(
                      (c) => c?.last4 == m.cardLast4,
                      orElse: () => null,
                    );
                if (found != null) cardId = found.id;
              }
              if (noteCtrl.text.isEmpty && m.summary.isNotEmpty) {
                noteCtrl.text = m.summary;
              }
            });
          }

          Future<void> pickProofAndOcr() async {
            final x = await ImagePicker().pickImage(
              source: ImageSource.gallery,
              imageQuality: 45,
              maxWidth: 960,
            );
            if (x == null) return;
            setS(() => busyOcr = true);
            try {
              final bytes = await x.readAsBytes();
              final mime = x.path.toLowerCase().endsWith('.png')
                  ? 'image/png'
                  : 'image/jpeg';
              proofDataUrl = 'data:$mime;base64,${base64Encode(bytes)}';

              final rec = TextRecognizer(script: TextRecognitionScript.latin);
              try {
                final res = await rec.processImage(InputImage.fromFilePath(x.path));
                if (res.text.trim().isNotEmpty) {
                  rawCtrl.text = res.text;
                  applyTextParse(res.text);
                }
              } finally {
                await rec.close();
              }
            } catch (e) {
              Get.snackbar('تعذر قراءة الصورة', '$e');
            } finally {
              if (ctx.mounted) setS(() => busyOcr = false);
            }
          }

          final usdPreview =
              double.tryParse(usdCtrl.text.replaceAll(',', '.')) ?? 0;
          final yerPreview =
              double.tryParse(yerCtrl.text.replaceAll(',', '.')) ?? 0;
          final liveCostRate =
              (usdPreview > 0 && yerPreview > 0) ? (yerPreview / usdPreview) : 0;

          return AlertDialog(
            title: const Text('تسجيل حركة بطاقة / مسحوبات / سداد',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
            content: SizedBox(
              width: MediaQuery.of(ctx).size.width * 0.92,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: busyOcr ? null : pickProofAndOcr,
                            icon: busyOcr
                                ? const SizedBox(
                                    width: 14,
                                    height: 14,
                                    child: CircularProgressIndicator(
                                        strokeWidth: 2))
                                : const Icon(Icons.document_scanner_outlined,
                                    size: 16),
                            label: Text(
                              proofDataUrl.isEmpty
                                  ? 'إرفاق صورة الإشعار وقراءتها (OCR)'
                                  : 'تم إرفاق الصورة ✓ (تغيير)',
                              style: const TextStyle(fontSize: 11),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: rawCtrl,
                      maxLines: 3,
                      decoration: InputDecoration(
                        labelText:
                            'أو الصق نص رسالة SMS / إيميل الكريمي هنا',
                        suffixIcon: IconButton(
                          tooltip: 'استخراج الأرقام تلقائياً',
                          icon: const Icon(Icons.auto_fix_high),
                          onPressed: () => applyTextParse(rawCtrl.text),
                        ),
                      ),
                    ),
                    if (batchMovements.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: T.primary.withOpacity(.08),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: T.primary.withOpacity(.3)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'تم التقاط ${batchMovements.length} حركات في اللقطة/النص:',
                              style: TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w800,
                                  color: T.primary),
                            ),
                            const SizedBox(height: 6),
                            ...batchMovements.map((b) => Padding(
                                  padding: const EdgeInsets.only(bottom: 4),
                                  child: Text('• ${b.summary}',
                                      style: const TextStyle(fontSize: 11)),
                                )),
                            const SizedBox(height: 6),
                            SizedBox(
                              width: double.infinity,
                              child: FilledButton(
                                onPressed: saving
                                    ? null
                                    : () async {
                                        setS(() => saving = true);
                                        var cid = cardId;
                                        if (cid.isEmpty) {
                                          cid = await _ops.saveCard(
                                              label: 'بطاقة الدفع',
                                              last4: '4588');
                                        }
                                        for (final b in batchMovements) {
                                          final effUsd = b.amountUsd > 0
                                              ? b.amountUsd
                                              : (b.amountYer > 0 &&
                                                      avgRateYerPerUsd > 0
                                                  ? b.amountYer /
                                                      avgRateYerPerUsd
                                                  : 0.0);
                                          await _ops.addCardTransaction(
                                            CardTransaction(
                                              id: '',
                                              cardId: cid,
                                              type: b.type,
                                              amountUsd: effUsd,
                                              feeUsd: b.feeUsd,
                                              amountYer: b.amountYer,
                                              proofImageUrl: proofDataUrl,
                                              rawText: rawCtrl.text,
                                              note: b.summary,
                                              occurredAt: DateTime.now(),
                                              createdAt: DateTime.now(),
                                            ),
                                          );
                                        }
                                        if (ctx.mounted) Navigator.pop(ctx);
                                      },
                                child: Text(
                                    'حفظ الـ ${batchMovements.length} حركات دفعة واحدة'),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    DropdownButtonFormField<CardTxType>(
                      value: type,
                      isExpanded: true,
                      decoration:
                          const InputDecoration(labelText: 'نوع الحركة'),
                      items: CardTxType.values
                          .map((t) => DropdownMenuItem(
                                value: t,
                                child: Text(t.labelAr,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 12)),
                              ))
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setS(() => type = v);
                      },
                    ),
                    const SizedBox(height: 8),
                    if (cards.isNotEmpty)
                      DropdownButtonFormField<String>(
                        value: cardId.isEmpty ? cards.first.id : cardId,
                        isExpanded: true,
                        decoration: const InputDecoration(labelText: 'البطاقة'),
                        items: cards
                            .map((c) => DropdownMenuItem(
                                  value: c.id,
                                  child: Text(c.displayTitle,
                                      style: const TextStyle(fontSize: 12)),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) setS(() => cardId = v);
                        },
                      ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: usdCtrl,
                            keyboardType:
                                const TextInputType.numberWithOptions(
                                    decimal: true),
                            onChanged: (_) => setS(() {}),
                            decoration: const InputDecoration(
                                labelText: 'المبلغ الصافي (USD)'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: feeCtrl,
                            keyboardType:
                                const TextInputType.numberWithOptions(
                                    decimal: true),
                            decoration: const InputDecoration(
                                labelText: 'رسوم التغذية (USD)'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: yerCtrl,
                      keyboardType:
                          const TextInputType.numberWithOptions(decimal: true),
                      onChanged: (_) => setS(() {}),
                      decoration: const InputDecoration(
                          labelText: 'المبلغ بالريال اليمني (YER)'),
                    ),
                    if (liveCostRate > 0)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(
                          'التكلفة الفعلية للدولار بهذه الحركة: ${liveCostRate.toStringAsFixed(2)} YER / 1 USD',
                          style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: AppColors.success),
                        ),
                      ),
                    if (type == CardTxType.sheinPurchase) ...[
                      const SizedBox(height: 8),
                      if (shipments.isNotEmpty)
                        DropdownButtonFormField<String>(
                          value: selectedShipmentId,
                          isExpanded: true,
                          decoration: const InputDecoration(
                              labelText: 'ربط بشحنة شي إن (اختياري)'),
                          items: [
                            const DropdownMenuItem(
                                value: '',
                                child: Text('بدون ربط بشحنة محددة',
                                    style: TextStyle(fontSize: 12))),
                            ...shipments.take(40).map((s) => DropdownMenuItem(
                                  value: s.id,
                                  child: Text(
                                    '${s.divisionType.emoji} ${s.sheinOrderNo.isEmpty ? s.customerLabel : s.sheinOrderNo}',
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 11.5),
                                  ),
                                )),
                          ],
                          onChanged: (v) {
                            if (v == null) return;
                            setS(() {
                              selectedShipmentId = v;
                              final found =
                                  shipments.cast<SheinShipment?>().firstWhere(
                                        (s) => s?.id == v,
                                        orElse: () => null,
                                      );
                              if (found != null) {
                                if (found.sheinOrderNo.isNotEmpty) {
                                  gshCtrl.text = found.sheinOrderNo;
                                }
                                if (found.accountCode.isNotEmpty) {
                                  accCodeCtrl.text = found.accountCode;
                                }
                                if (found.bankCommission > 0 &&
                                    commCtrl.text.isEmpty) {
                                  commCtrl.text =
                                      found.bankCommission.toStringAsFixed(2);
                                }
                              }
                            });
                          },
                        ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: gshCtrl,
                              decoration: const InputDecoration(
                                  labelText: 'رقم شحنة شي إن (GSH...)'),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: commCtrl,
                              keyboardType:
                                  const TextInputType.numberWithOptions(
                                      decimal: true),
                              decoration: const InputDecoration(
                                  labelText: 'عمولة البنك 💱'),
                            ),
                          ),
                        ],
                      ),
                    ],
                    if (type == CardTxType.bankRefundDeposit) ...[
                      const SizedBox(height: 6),
                      SwitchListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        title: const Text(
                            'احتسابها كمسحوب شخصي على المدير (عليه)',
                            style: TextStyle(fontSize: 11.5)),
                        value: countsAsPersonal,
                        onChanged: (v) => setS(() => countsAsPersonal = v),
                      ),
                    ],
                    const SizedBox(height: 8),
                    TextField(
                      controller: noteCtrl,
                      decoration: const InputDecoration(
                          labelText: 'ملاحظة (مثلاً: سحب شخصي / إيداع سداد)'),
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: const Text('إلغاء')),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        final rawUsd = double.tryParse(
                                usdCtrl.text.replaceAll(',', '.')) ??
                            0;
                        final rawFee = double.tryParse(
                                feeCtrl.text.replaceAll(',', '.')) ??
                            0;
                        final rawYer = double.tryParse(
                                yerCtrl.text.replaceAll(',', '.')) ??
                            0;
                        if (rawUsd <= 0 && rawYer <= 0) {
                          Get.snackbar('بيانات ناقصة',
                              'أدخل المبلغ بالدولار أو باليمني');
                          return;
                        }
                        setS(() => saving = true);
                        var targetCardId = cardId;
                        if (targetCardId.isEmpty) {
                          targetCardId = await _ops.saveCard(
                              label: 'ماستركارد الكريمي', last4: '4588');
                        }
                        final effUsd = rawUsd > 0
                            ? rawUsd
                            : (avgRateYerPerUsd > 0
                                ? rawYer / avgRateYerPerUsd
                                : 0.0);
                        await _ops.addCardTransaction(
                          CardTransaction(
                            id: '',
                            cardId: targetCardId,
                            type: type,
                            amountUsd: effUsd,
                            feeUsd: rawFee,
                            amountYer: rawYer,
                            effectiveRateYerPerUsd:
                                (rawUsd > 0 && rawYer > 0) ? rawYer / rawUsd : 0,
                            bankCommission: double.tryParse(
                                    commCtrl.text.replaceAll(',', '.')) ??
                                0,
                            countsAsPersonalDebt: countsAsPersonal,
                            shipmentId: selectedShipmentId,
                            sheinOrderNo: gshCtrl.text.trim().toUpperCase(),
                            accountCode: accCodeCtrl.text.trim(),
                            proofImageUrl: proofDataUrl,
                            rawText: rawCtrl.text.trim(),
                            note: noteCtrl.text.trim(),
                            occurredAt: DateTime.now(),
                            createdAt: DateTime.now(),
                          ),
                        );
                        if (ctx.mounted) Navigator.pop(ctx);
                      },
                child: const Text('حفظ الحركة'),
              ),
            ],
          );
        },
      ),
    );
  }

  void _zoomImage(BuildContext ctx, String dataUrl, String title) {
    showDialog<void>(
      context: ctx,
      builder: (dctx) => Dialog(
        backgroundColor: Colors.black,
        insetPadding: const EdgeInsets.all(10),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            AppBar(
              backgroundColor: Colors.black,
              foregroundColor: Colors.white,
              title: Text(title, style: const TextStyle(fontSize: 12.5)),
              leading: IconButton(
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.of(dctx).pop(),
              ),
            ),
            SizedBox(
              height: MediaQuery.of(dctx).size.height * 0.72,
              width: double.infinity,
              child: InteractiveViewer(
                minScale: 0.7,
                maxScale: 5.0,
                child: _OpsImage(url: dataUrl, fit: BoxFit.contain),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _KpiBox extends StatelessWidget {
  final String title;
  final String value;
  final String sub;
  final Color color;
  final IconData icon;

  const _KpiBox({
    required this.title,
    required this.value,
    required this.sub,
    required this.color,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 170,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: T.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: color),
          const SizedBox(height: 6),
          Text(value,
              style: TextStyle(
                  fontSize: 14.5, fontWeight: FontWeight.w900, color: color)),
          const SizedBox(height: 2),
          Text(title,
              style: TextStyle(
                  fontSize: 10.5, fontWeight: FontWeight.w700, color: T.text)),
          if (sub.isNotEmpty)
            Text(sub, style: TextStyle(fontSize: 9.5, color: T.muted)),
        ],
      ),
    );
  }
}

class _OpsImage extends StatelessWidget {
  final String url;
  final BoxFit fit;

  const _OpsImage({required this.url, this.fit = BoxFit.cover});

  @override
  Widget build(BuildContext context) {
    if (url.startsWith('data:')) {
      try {
        final idx = url.indexOf(',');
        final bytes = base64Decode(idx >= 0 ? url.substring(idx + 1) : url);
        return Image.memory(bytes, fit: fit);
      } catch (_) {
        return const Center(child: Icon(Icons.broken_image_outlined));
      }
    }
    return Image.network(url,
        fit: fit,
        errorBuilder: (_, __, ___) =>
            const Center(child: Icon(Icons.broken_image_outlined)));
  }
}
