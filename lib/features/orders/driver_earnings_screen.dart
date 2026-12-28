import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';

/// IMP-ORDER-V14.9.4D.1a: شاشة «مستحقاتي» للمندوب (أجر التوصيل باليمني فقط — بدون 4 ر.س/قطعة).
class DriverEarningsScreen extends StatefulWidget {
  const DriverEarningsScreen({super.key});

  @override
  State<DriverEarningsScreen> createState() => _DriverEarningsScreenState();
}

class _DriverEarningsScreenState extends State<DriverEarningsScreen> {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  bool _loading = true;
  bool _submitting = false;
  String _error = '';

  double _collectedLocal = 0;
  double _driverFeesTotal = 0;
  double _verifiedWaybillOutlay = 0;
  List<QueryDocumentSnapshot<Map<String, dynamic>>> _orders = const [];
  List<QueryDocumentSnapshot<Map<String, dynamic>>> _settlements = const [];

  double get _netHandover => _collectedLocal - _driverFeesTotal - _verifiedWaybillOutlay;

  String get _uid => Get.isRegistered<AuthService>() ? (Get.find<AuthService>().user.value?.uid ?? '') : '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (_uid.isEmpty) {
      setState(() {
        _loading = false;
        _error = 'سجّل الدخول بحساب مندوب أولاً.';
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = '';
    });
    try {
      final ordersSnap = await _db
          .collection('orders')
          .where('assignedDriverId', isEqualTo: _uid)
          .where('status', isEqualTo: 'delivered')
          .limit(50)
          .get();

      final settleSnap = await _db
          .collection('cash_settlements')
          .where('driverId', isEqualTo: _uid)
          .orderBy('createdAt', descending: true)
          .limit(20)
          .get();

      double collected = 0;
      double fees = 0;
      double outlay = 0;
      for (final d in ordersSnap.docs) {
        final m = d.data();
        if (m['cashReconciled'] == true) continue;
        collected += (m['remainingLocal'] as num?)?.toDouble() ?? (m['codAmountYer'] as num?)?.toDouble() ?? 0;
        fees += (m['driverDeliveryFeeLocal'] as num?)?.toDouble() ?? 0;
        if (m['waybillApprovalStatus'] == 'approved') {
          outlay += (m['verifiedWaybillOutlayYer'] as num?)?.toDouble() ?? 0;
        }
      }

      setState(() {
        _orders = ordersSnap.docs;
        _settlements = settleSnap.docs;
        _collectedLocal = collected;
        _driverFeesTotal = fees;
        _verifiedWaybillOutlay = outlay;
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = 'تعذّر تحميل المستحقات: $e';
        _loading = false;
      });
    }
  }

  Future<void> _requestSettlement() async {
    if (_orders.isEmpty) {
      Get.snackbar('لا توجد طلبات', 'لا توجد طلبات مسلّمة بانتظار التسوية.');
      return;
    }
    setState(() => _submitting = true);
    try {
      final orderIds = _orders
          .where((d) => d.data()['cashReconciled'] != true)
          .map((d) => d.id)
          .toList();
      if (orderIds.isEmpty) {
        Get.snackbar('تمت التسوية', 'جميع الطلبات الحالية مسوّاة بالفعل.');
        return;
      }
      await _db.collection('cash_settlements').add(<String, dynamic>{
        'driverId': _uid,
        'orderIds': orderIds,
        'totalCollectedYer': _collectedLocal,
        'driverDeliveryFeesTotal': _driverFeesTotal,
        'verifiedWaybillOutlayYer': _verifiedWaybillOutlay,
        'netHandoverAmount': _netHandover,
        'status': 'pending',
        'statsCounted': false,
        'createdAt': FieldValue.serverTimestamp(),
      });
      Get.snackbar('تم إرسال الطلب', 'أُرسل طلب التسوية اليومية للمحاسب.');
      await _load();
    } catch (e) {
      Get.snackbar('خطأ', '$e');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final companyOwes = _netHandover < 0;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('مستحقاتي والتسوية'),
          actions: [
            IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
          ],
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error.isNotEmpty
                ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error)))
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: companyOwes
                                ? Colors.teal.withOpacity(.12)
                                : AppColors.primary.withOpacity(.10),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(
                              color: companyOwes ? Colors.teal : AppColors.primary,
                              width: 1,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Text(
                                companyOwes
                                    ? 'مستحق للمندوب من الشركة: ${_netHandover.abs().toStringAsFixed(0)} ر.ي'
                                    : 'صافي المبلغ المطلوب توريده: ${_netHandover.toStringAsFixed(0)} ر.ي',
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w900,
                                  color: companyOwes ? Colors.teal.shade800 : AppColors.primary,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text('إجمالي التحصيل النقدي: ${_collectedLocal.toStringAsFixed(0)} ر.ي', style: const TextStyle(fontSize: 12.5)),
                              Text('حق التوصيل (بدون عمولة فرز): ${_driverFeesTotal.toStringAsFixed(0)} ر.ي', style: const TextStyle(fontSize: 12.5)),
                              Text('مصاريف بوالص مكتب الشحن المعتمدة: ${_verifiedWaybillOutlay.toStringAsFixed(0)} ر.ي', style: const TextStyle(fontSize: 12.5)),
                              const SizedBox(height: 12),
                              ElevatedButton.icon(
                                onPressed: _submitting ? null : _requestSettlement,
                                icon: const Icon(Icons.account_balance_wallet_outlined, size: 18),
                                label: Text(_submitting ? 'جارٍ الإرسال...' : 'طلب تسوية'),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),
                        const Text('الطلبات المسلّمة الأخيرة', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                        const SizedBox(height: 8),
                        ..._orders.map((d) {
                          final m = d.data();
                          final orderNo = '${m['orderNo'] ?? d.id}';
                          final fee = (m['driverDeliveryFeeLocal'] as num?)?.toDouble() ?? 0;
                          final mode = '${m['shippingMode'] ?? 'local'}';
                          final wbStatus = '${m['waybillApprovalStatus'] ?? ''}';
                          return Card(
                            child: ListTile(
                              title: Text('طلب #$orderNo', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                              subtitle: Text(
                                mode == 'gov_office'
                                    ? 'تسليم مكتب شحن (أجر = 0)${wbStatus.isNotEmpty ? ' · $wbStatus' : ''}'
                                    : 'توصيل ${mode == 'gov_courier' ? 'مندوب محافظة' : 'محلي'}',
                                style: const TextStyle(fontSize: 11.5),
                              ),
                              trailing: Text(
                                '${fee.toStringAsFixed(0)} ر.ي',
                                style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 12.5),
                              ),
                            ),
                          );
                        }),
                        if (_orders.isEmpty)
                          const Padding(
                            padding: EdgeInsets.all(20),
                            child: Center(child: Text('لا توجد طلبات مسلّمة حالياً')),
                          ),
                        const SizedBox(height: 16),
                        const Text('طلبات التسوية السابقة', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                        const SizedBox(height: 8),
                        ..._settlements.map((s) {
                          final m = s.data();
                          final net = (m['netHandoverAmount'] as num?)?.toDouble() ?? 0;
                          return Card(
                            child: ListTile(
                              title: Text('حالة: ${m['status'] ?? 'pending'}', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                              subtitle: Text(
                                net < 0
                                    ? 'مستحق للمندوب من الشركة: ${net.abs().toStringAsFixed(0)} ر.ي'
                                    : 'توريد: ${net.toStringAsFixed(0)} ر.ي',
                                style: const TextStyle(fontSize: 11.5),
                              ),
                            ),
                          );
                        }),
                      ],
                    ),
                  ),
      ),
    );
  }
}
