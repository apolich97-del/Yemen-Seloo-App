import 'package:cloud_firestore/cloud_firestore.dart' hide Order;
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/models/currency.dart';
import '../../../core/models/order.dart';
import '../../../core/routes/app_routes.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/services/receipt_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../admin/role_guard.dart';
import '../../support_requests/data/support_requests_service.dart';

/// شاشة ذمم العملاء المستقلة — تعتمد على `orders/{o}/receipts/{r}` (بلا `debt_payments` وبلا `onSnapshot`).
class CustomerDebtsScreen extends StatefulWidget {
  const CustomerDebtsScreen({super.key});

  @override
  State<CustomerDebtsScreen> createState() => _CustomerDebtsScreenState();
}

class _CustomerDebtsScreenState extends State<CustomerDebtsScreen> {
  final _db = FirebaseFirestore.instance;
  final _searchCtrl = TextEditingController();

  final List<Order> _cache = <Order>[];
  final Map<String, String> _customerNames = <String, String>{};
  final Map<String, String> _customerPhones = <String, String>{};
  DocumentSnapshot<Map<String, dynamic>>? _lastDoc;
  bool _hasMore = true;
  bool _loading = false;
  bool _loadingMore = false;
  String _error = '';
  String _filterTab = 'all'; // all | deferred | historical | both
  String _query = '';

  @override
  void initState() {
    super.initState();
    _fetchPage(reset: true);
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchPage({bool reset = false}) async {
    if (_loading || _loadingMore) return;
    setState(() {
      if (reset) {
        _loading = true;
        _error = '';
      } else {
        _loadingMore = true;
      }
    });
    try {
      Query<Map<String, dynamic>> q = _db
          .collection('orders')
          .where('remainingLocal', isGreaterThan: 0.5)
          .orderBy('remainingLocal', descending: true)
          .limit(50);
      if (!reset && _lastDoc != null) {
        q = q.startAfterDocument(_lastDoc!);
      }
      final snap = await q.get();
      if (reset) {
        _cache.clear();
        _customerNames.clear();
        _customerPhones.clear();
      }
      for (final d in snap.docs) {
        final raw = d.data();
        final order = Order.fromDoc(d.id, raw);
        _cache.add(order);
        _customerNames[d.id] = (raw['customerName'] ?? order.address.receiverName).toString();
        _customerPhones[d.id] = (raw['customerPhone'] ?? order.address.phone).toString();
      }
      _lastDoc = snap.docs.isNotEmpty ? snap.docs.last : _lastDoc;
      _hasMore = snap.docs.length == 50;
    } catch (e) {
      _error = '$e';
    } finally {
      if (mounted) {
        setState(() {
          _loading = false;
          _loadingMore = false;
        });
      }
    }
  }

  List<Order> get _filtered {
    final q = _query.trim().toLowerCase();
    return _cache.where((o) {
      final isDef = o.paymentPlan == 'half_deferred';
      final isHist = o.isHistorical;
      if (_filterTab == 'deferred' && !isDef) return false;
      if (_filterTab == 'historical' && !isHist) return false;
      if (_filterTab == 'both' && !(isDef && isHist)) return false;
      if (q.isEmpty) return true;
      final name = (_customerNames[o.id] ?? '').toLowerCase();
      final phone = (_customerPhones[o.id] ?? '').toLowerCase();
      return name.contains(q) ||
          phone.contains(q) ||
          o.orderNo.toLowerCase().contains(q) ||
          o.previousOrderRef.toLowerCase().contains(q);
    }).toList();
  }

  double get _totalRemainingSar => _filtered.fold<double>(
        0.0,
        (sum, o) => sum + (o.exchangeRate > 0 ? o.remainingLocal / o.exchangeRate : o.remainingLocal),
      );

  Future<void> _sendReminder(Order o) async {
    final phone = _customerPhones[o.id] ?? o.address.phone;
    final name = _customerNames[o.id] ?? 'عميلنا العزيز';
    final msg = 'مرحباً $name، تذكير ودي من يمن سيلو بخصوص المتبقي للطلب رقم ${o.orderNo}: ${formatMoney(o.remainingLocal, o.currency)}.';
    final url = SupportRequestsService.buildWhatsappUrl(phone, message: msg);
    final uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _recordPaymentReceipt(Order o) async {
    final amountCtrl = TextEditingController(text: o.remainingLocal.toStringAsFixed(0));
    final refCtrl = TextEditingController();
    final noteCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text('تسجيل دفعة — ${o.orderNo}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              TextField(
                controller: amountCtrl,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: InputDecoration(labelText: 'المبلغ (${o.currency.shortAr})'),
              ),
              TextField(controller: refCtrl, decoration: const InputDecoration(labelText: 'رقم الحوالة / المرجع')),
              TextField(controller: noteCtrl, decoration: const InputDecoration(labelText: 'ملاحظة')),
            ],
          ),
          actions: <Widget>[
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
            ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('إصدار إيصال')),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final amount = double.tryParse(amountCtrl.text.trim()) ?? 0;
    if (amount <= 0) {
      Get.snackbar('تنبيه', 'أدخل مبلغاً أكبر من صفر');
      return;
    }
    try {
      final reviewerUid =
          Get.isRegistered<AuthService>() ? (Get.find<AuthService>().uid ?? '') : '';
      final receiptNo = await Get.find<ReceiptService>().createApprovedAndApply(
        order: o,
        amountLocal: amount,
        refNo: refCtrl.text.trim(),
        senderName: _customerNames[o.id] ?? o.address.receiverName,
        note: noteCtrl.text.trim().isEmpty ? 'دفعة من شاشة ذمم العملاء' : noteCtrl.text.trim(),
        proofUrl: '',
        reviewer: reviewerUid,
      );
      Get.snackbar('تم تسجيل الدفعة', 'الإيصال $receiptNo مسجّل وخُصم من المتبقي بنجاح');
      await _fetchPage(reset: true);
    } catch (e) {
      Get.snackbar('تعذر التسجيل', '$e');
    }
  }

  Widget _tabChip(String key, String label) {
    final active = _filterTab == key;
    return ChoiceChip(
      label: Text(label, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
      selected: active,
      onSelected: (_) => setState(() => _filterTab = key),
    );
  }

  @override
  Widget build(BuildContext context) {
    final items = _filtered;
    return RoleGuard(
      allow: const <String>['admin', 'manager', 'owner', 'accountant', 'accounting', 'cs', 'support'],
      child: Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          backgroundColor: T.bg,
          appBar: AppBar(
            title: const Text('ذمم العملاء'),
            actions: <Widget>[
              IconButton(
                onPressed: _loading ? null : () => _fetchPage(reset: true),
                icon: const Icon(Icons.refresh),
              ),
            ],
          ),
          body: Column(
            children: <Widget>[
              Container(
                width: double.infinity,
                margin: const EdgeInsets.fromLTRB(14, 12, 14, 8),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: T.card,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: T.border),
                ),
                child: Row(
                  children: <Widget>[
                    const Icon(Icons.account_balance_wallet_outlined),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'إجمالي الذمم المعروضة (${items.length} طلب): ${formatMoney(_totalRemainingSar, AppCurrency.sar)}',
                        style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5, color: T.text),
                      ),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14),
                child: TextField(
                  controller: _searchCtrl,
                  onChanged: (v) => setState(() => _query = v),
                  decoration: const InputDecoration(
                    hintText: 'بحث بالاسم أو الجوال أو رقم الطلب…',
                    prefixIcon: Icon(Icons.search),
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.fromLTRB(14, 8, 14, 6),
                child: Wrap(
                  spacing: 8,
                  children: <Widget>[
                    _tabChip('all', 'الكل'),
                    _tabChip('deferred', 'آجل'),
                    _tabChip('historical', 'تاريخي'),
                    _tabChip('both', 'كلاهما'),
                  ],
                ),
              ),
              Expanded(
                child: _loading
                    ? const Center(child: CircularProgressIndicator())
                    : _error.isNotEmpty
                        ? Center(child: Text('تعذر التحميل: $_error'))
                        : ListView.builder(
                            padding: const EdgeInsets.all(14),
                            itemCount: items.length + (_hasMore ? 1 : 0),
                            itemBuilder: (_, idx) {
                              if (idx >= items.length) {
                                return TextButton(
                                  onPressed: _loadingMore ? null : () => _fetchPage(reset: false),
                                  child: Text(_loadingMore ? 'جارٍ تحميل المزيد…' : 'تحميل 50 طلباً إضافياً'),
                                );
                              }
                              final o = items[idx];
                              final lastDate = o.payment.confirmedAt ?? o.payment.submittedAt;
                              final lastDateStr = lastDate == null
                                  ? '—'
                                  : '${lastDate.year}-${lastDate.month.toString().padLeft(2, '0')}-${lastDate.day.toString().padLeft(2, '0')}';
                              return Card(
                                margin: const EdgeInsets.only(bottom: 10),
                                child: Padding(
                                  padding: const EdgeInsets.all(12),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: <Widget>[
                                      Row(
                                        children: <Widget>[
                                          Expanded(
                                            child: Text(
                                              '${_customerNames[o.id] ?? 'عميل'} · ${o.orderNo}',
                                              style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5),
                                            ),
                                          ),
                                          if (o.isHistorical)
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                              decoration: BoxDecoration(
                                                color: Colors.amber.withOpacity(0.18),
                                                borderRadius: BorderRadius.circular(8),
                                              ),
                                              child: Text(
                                                o.previousOrderRef.isNotEmpty
                                                    ? 'طلب سابق · ${o.previousOrderRef}'
                                                    : 'طلب سابق',
                                                style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800),
                                              ),
                                            ),
                                        ],
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        'الجوال: ${_customerPhones[o.id] ?? o.address.phone} · الخطة: ${o.paymentPlan} · آخر دفعة: $lastDateStr',
                                        style: TextStyle(fontSize: 11.5, color: T.muted),
                                      ),
                                      const SizedBox(height: 6),
                                      Text(
                                        'الإجمالي: ${formatMoney(o.totalLocal, o.currency)} · المدفوع: ${formatMoney(o.paidTotalLocal, o.currency)} · المتبقي: ${formatMoney(o.remainingLocal, o.currency)}',
                                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                                      ),
                                      const SizedBox(height: 8),
                                      Wrap(
                                        spacing: 8,
                                        children: <Widget>[
                                          ElevatedButton.icon(
                                            onPressed: () => _recordPaymentReceipt(o),
                                            icon: const Icon(Icons.receipt_long, size: 15),
                                            label: const Text('تسجيل دفعة', style: TextStyle(fontSize: 11.5)),
                                          ),
                                          OutlinedButton.icon(
                                            onPressed: () => Get.toNamed(AppRoutes.orderDetail, arguments: o.id),
                                            icon: const Icon(Icons.visibility_outlined, size: 15),
                                            label: const Text('عرض الطلب', style: TextStyle(fontSize: 11.5)),
                                          ),
                                          OutlinedButton.icon(
                                            onPressed: () => _sendReminder(o),
                                            style: OutlinedButton.styleFrom(foregroundColor: T.whatsapp),
                                            icon: const Icon(Icons.chat, size: 15),
                                            label: const Text('تذكير واتساب', style: TextStyle(fontSize: 11.5)),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              );
                            },
                          ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
