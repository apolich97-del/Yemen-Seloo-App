import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart' show FirebaseFirestore;
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/models/order.dart';
import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';
import 'order_preview_sheet.dart';
import 'presentation/vip_delegates_screen.dart';
import '../support/presentation/pricing_requests_queue.dart';
import '../support/data/support_models.dart';
import '../support/data/support_service.dart';

/// تبويب «دعم العملاء وتحليل الأسئلة» في لوحة الإدارة.
class AdminSupportTab extends StatefulWidget {
  const AdminSupportTab({super.key});

  @override
  State<AdminSupportTab> createState() => _AdminSupportTabState();
}

class _AdminSupportTabState extends State<AdminSupportTab> {
  final _svc = Get.find<SupportService>();
  List<FaqSuggestion> _faqs = const <FaqSuggestion>[];
  bool _loadingFaqs = false;

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 2),
            child: Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => Get.to(() => const VipDelegatesScreen()),
                    icon: const Icon(Icons.workspace_premium_outlined, size: 17),
                    label: const Text(
                      'بوابة مندوبي VIP',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 11.5),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () =>
                        Get.to(() => const PricingRequestsQueueScreen()),
                    icon: const Icon(Icons.price_check_outlined, size: 17),
                    label: const Text(
                      'غرفة تسعير العملاء',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 11.5),
                    ),
                  ),
                ),
              ],
            ),
          ),
          TabBar(
            labelColor: T.primary,
            indicatorColor: AppColors.primary,
            tabs: [
              Tab(text: 'محادثات العملاء'),
              Tab(text: 'تحليل الأسئلة المتكررة'),
            ],
          ),
          Expanded(
            child: TabBarView(
              children: [_threadsList(), _faqAnalysis()],
            ),
          ),
        ],
      ),
    );
  }

  // ═══════════ المحادثات ═══════════

  Widget _threadsList() => StreamBuilder<List<SupportThread>>(
        stream: _svc.allThreads(),
        builder: (context, snap) {
          final list = snap.data ?? const <SupportThread>[];
          if (list.isEmpty) {
            return Center(
                child: Text('لا توجد محادثات بعد',
                    style: TextStyle(fontSize: 12, color: T.muted)));
          }
          return ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: list.length,
            itemBuilder: (_, i) => _threadRow(list[i]),
          );
        },
      );

  Widget _threadRow(SupportThread t) {
    final color = t.mode == 'waiting_agent'
        ? AppColors.danger
        : t.mode == 'live'
            ? AppColors.success
            : AppColors.primary;
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        onTap: () => _openThread(t),
        title: Row(
          children: [
            Text(t.orderNo.isEmpty ? 'استفسار عام' : t.orderNo,
                style: const TextStyle(
                    fontSize: 12.5, fontWeight: FontWeight.w800)),
            const SizedBox(width: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              decoration: BoxDecoration(
                  color: color.withOpacity(.12),
                  borderRadius: BorderRadius.circular(20)),
              child: Text(t.modeAr,
                  style: TextStyle(
                      fontSize: 9, fontWeight: FontWeight.w900, color: color)),
            ),
            if (t.unreadForAgent > 0) ...[
              const SizedBox(width: 6),
              CircleAvatar(
                radius: 8,
                backgroundColor: AppColors.danger,
                child: Text('${t.unreadForAgent}',
                    style:
                        const TextStyle(fontSize: 8, color: Colors.white)),
              ),
            ],
          ],
        ),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (t.summary.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(t.summary,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                        fontSize: 10.5, height: 1.5, color: T.muted)),
              ),
            if (t.lastMessage.isNotEmpty)
              Text('آخر رسالة: ${t.lastMessage}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                      fontSize: 10.5, color: T.primary)),
          ],
        ),
        trailing: const Icon(Icons.chevron_left, size: 18),
      ),
    );
  }

  Future<void> _openThread(SupportThread t) async {
    await _svc.markReadForAgent(t.id);
    if (!mounted) return;
    Get.to(() => _AgentChatScreen(thread: t));
  }

  // ═══════════ تحليل الأسئلة ═══════════

  Widget _faqAnalysis() => ListView(
        padding: const EdgeInsets.all(12),
        children: [
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: T.bg,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Text(
              'يقرأ النظام سجل أسئلة الدردشة وعبارات البحث، ويجمع المتكرر منها، '
              'ثم تقترح صياغة سؤال وجواب وخطوات. اعتمد ما تريد نشره في دليل العملاء.',
              style: TextStyle(fontSize: 11, height: 1.6, color: T.muted),
            ),
          ),
          const SizedBox(height: 10),
          ElevatedButton.icon(
            onPressed: _loadingFaqs ? null : _runAnalysis,
            icon: const Icon(Icons.auto_awesome, size: 16),
            label: Text(_loadingFaqs
                ? 'جارٍ التحليل…'
                : 'تحليل الأسئلة المتكررة'),
          ),
          const SizedBox(height: 10),
          ..._faqs.map(_faqCard),
        ],
      );

  Future<void> _runAnalysis() async {
    setState(() => _loadingFaqs = true);
    try {
      final list = await _svc.analyseFaqs();
      if (mounted) setState(() => _faqs = list);
      if (list.isEmpty) {
        Get.snackbar('لا توجد بيانات كافية',
            'تحتاج أسئلة مكررة مرتين على الأقل في السجل');
      }
    } finally {
      if (mounted) setState(() => _loadingFaqs = false);
    }
  }

  Widget _faqCard(FaqSuggestion s) => Card(
        margin: const EdgeInsets.only(bottom: 10),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(s.question,
                        style: const TextStyle(
                            fontSize: 12.5, fontWeight: FontWeight.w800)),
                  ),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(
                        color: AppColors.accent.withOpacity(.2),
                        borderRadius: BorderRadius.circular(20)),
                    child: Text('${s.count}×',
                        style: const TextStyle(
                            fontSize: 9, fontWeight: FontWeight.w900)),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text('المرحلة: ${s.stage}',
                  style: TextStyle(
                      fontSize: 10.5, color: T.muted)),
              const SizedBox(height: 4),
              Text(s.answer,
                  style: const TextStyle(fontSize: 11, height: 1.5)),
              if (s.examples.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text('من كلام العملاء: ${s.examples.join(' · ')}',
                    style: TextStyle(
                        fontSize: 10, color: T.muted)),
              ],
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton(
                      onPressed: () async {
                        await _svc.publishSuggestion(s);
                        setState(() => _faqs = _faqs
                            .where((e) => e.key != s.key)
                            .toList());
                        Get.snackbar('نُشر', 'أُضيف السؤال إلى دليل العملاء');
                      },
                      child: const Text('اعتماد ونشر'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () async {
                        await _svc.ignoreSuggestion(s.key);
                        setState(() => _faqs = _faqs
                            .where((e) => e.key != s.key)
                            .toList());
                      },
                      child: const Text('تجاهل'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      );
}

/// محادثة الموظف مع العميل.
class _AgentChatScreen extends StatefulWidget {
  const _AgentChatScreen({required this.thread});

  final SupportThread thread;

  @override
  State<_AgentChatScreen> createState() => _AgentChatScreenState();
}

class _AgentChatScreenState extends State<_AgentChatScreen> {
  final _svc = Get.find<SupportService>();
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.thread.orderNo.isEmpty
            ? 'محادثة عميل'
            : 'محادثة الطلب ${widget.thread.orderNo}'),
        actions: [
          if (widget.thread.orderNo.isNotEmpty)
            IconButton(
              tooltip: 'عرض الطلب',
              icon: Icon(Icons.receipt_long_outlined, color: T.primary),
              onPressed: _openOrder,
            ),
          IconButton(
            tooltip: 'إعادة للمساعد الذكي',
            icon: const Icon(Icons.smart_toy_outlined),
            onPressed: () async {
              await _svc.returnToBot(widget.thread.id);
              Get.snackbar('تم', 'عادت المحادثة للمساعد الذكي');
            },
          ),
          IconButton(
            tooltip: 'إغلاق التذكرة',
            icon: const Icon(Icons.check_circle_outline),
            onPressed: () async {
              await _svc.closeThread(widget.thread.id);
              Get.back();
            },
          ),
        ],
      ),
      body: Column(
        children: [
          if (widget.thread.summary.isNotEmpty)
            Container(
              width: double.infinity,
              color: T.bg,
              padding: const EdgeInsets.all(10),
              child: Text(widget.thread.summary,
                  style: const TextStyle(fontSize: 10.5, height: 1.5)),
            ),
          Expanded(
            child: StreamBuilder<List<SupportMessage>>(
              stream: _svc.messages(widget.thread.id),
              builder: (context, snap) {
                final list = snap.data ?? const <SupportMessage>[];
                return ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: list.length,
                  itemBuilder: (_, i) {
                    final m = list[i];
                    final mine = m.isAgent;
                    return Align(
                      alignment:
                          mine ? Alignment.centerLeft : Alignment.centerRight,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(10),
                        constraints: BoxConstraints(
                            maxWidth:
                                MediaQuery.of(context).size.width * .78),
                        decoration: BoxDecoration(
                          color: mine ? AppColors.primary : T.card,
                          borderRadius: BorderRadius.circular(12),
                          border:
                              Border.all(color: T.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                                mine
                                    ? 'أنت'
                                    : m.isCustomer
                                        ? 'العميل'
                                        : 'المساعد الذكي',
                                style: TextStyle(
                                    fontSize: 9,
                                    fontWeight: FontWeight.w900,
                                    color: mine
                                        ? Colors.white70
                                        : T.muted)),
                            const SizedBox(height: 3),
                            if (m.imageUrl.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 6),
                                child: ClipRRect(
                                  borderRadius: BorderRadius.circular(8),
                                  child: Image.memory(
                                      base64Decode(m.imageUrl.substring(
                                          m.imageUrl.indexOf(',') + 1)),
                                      height: 130,
                                      fit: BoxFit.cover),
                                ),
                              ),
                            Text(m.text,
                                style: TextStyle(
                                    fontSize: 12,
                                    height: 1.6,
                                    color: mine ? Colors.white : T.text)),
                          ],
                        ),
                      ),
                    );
                  },
                );
              },
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(8),
              child: Column(
                children: [
                  SizedBox(
                    height: 34,
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      children: _quickReplies
                          .map((q) => Padding(
                                padding: const EdgeInsets.only(left: 6),
                                child: ActionChip(
                                  backgroundColor: T.card,
                                  side: BorderSide(color: T.border),
                                  label: Text(q,
                                      style: TextStyle(
                                          fontSize: 10.5, color: T.primary)),
                                  onPressed: () => _reply(text: q),
                                ),
                              ))
                          .toList(),
                    ),
                  ),
                  Row(
                    children: [
                      IconButton(
                        tooltip: 'إرفاق صورة',
                        icon: Icon(Icons.image_outlined, color: T.muted),
                        onPressed: _pickImage,
                      ),
                      Expanded(
                        child: TextField(
                          controller: _text,
                          decoration:
                              const InputDecoration(hintText: 'ردّك على العميل…'),
                          onSubmitted: (_) => _reply(),
                        ),
                      ),
                      IconButton(
                        icon: Icon(Icons.send, color: T.primary),
                        onPressed: _reply,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  static const List<String> _quickReplies = <String>[
    'تم استلام طلبك وسنبدأ التجهيز',
    'جارٍ التحقق من الحوالة',
    'تم شحن طلبك، رقم التتبع بالأسفل',
    'المتبقي من الآجل مستحق عند التسليم',
    'شكراً لتواصلك مع يمن سيلو',
  ];

  Future<void> _reply({String? text, String imageUrl = ''}) async {
    final t = (text ?? _text.text).trim();
    if (t.isEmpty && imageUrl.isEmpty) return;
    final name = Get.find<AuthService>().user.value?.displayName ?? 'خدمة العملاء';
    await _svc.agentReply(widget.thread.id, t,
        imageUrl: imageUrl,
        byName: name.isEmpty ? 'خدمة العملاء' : name);
    if (text == null) _text.clear();
  }

  Future<void> _pickImage() async {
    final x = await ImagePicker().pickImage(
        source: ImageSource.gallery, imageQuality: 40, maxWidth: 900);
    if (x == null) return;
    final bytes = await x.readAsBytes();
    final mime =
        x.path.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    await _reply(
        text: _text.text, imageUrl: 'data:$mime;base64,${base64Encode(bytes)}');
  }

  Future<void> _openOrder() async {
    try {
      final snap = await FirebaseFirestore.instance
          .collection('orders')
          .where('orderNo', isEqualTo: widget.thread.orderNo)
          .limit(1)
          .get();
      if (snap.docs.isEmpty) {
        Get.snackbar('غير موجود', 'لم يُعثر على الطلب ${widget.thread.orderNo}');
        return;
      }
      final d = snap.docs.first;
      await showOrderPreview(Order.fromDoc(d.id, d.data()));
    } catch (e) {
      Get.snackbar('تعذر العرض', '$e');
    }
  }
}
