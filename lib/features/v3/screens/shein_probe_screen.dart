import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

class SheinProbeScreen extends StatefulWidget {
  const SheinProbeScreen({super.key});

  @override
  State<SheinProbeScreen> createState() => _SheinProbeScreenState();
}

class _SheinProbeScreenState extends State<SheinProbeScreen>
    with WidgetsBindingObserver {
  static const MethodChannel _channel = MethodChannel('shein_probe');
  static const String _cartTestUrl =
      'https://onelink.shein.com/63/6ank209zxbme?shc=2_RMFVmCjRXwR';
  static final RegExp _priceRegex = RegExp(r'\d{1,4}[.,]\d{2}');

  bool _serviceEnabled = false;
  bool _loading = false;
  String _treeText = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refreshServiceStatus();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshServiceStatus();
    }
  }

  Future<void> _refreshServiceStatus() async {
    try {
      final bool enabled =
          await _channel.invokeMethod<bool>('isServiceEnabled') ?? false;
      if (mounted) {
        setState(() => _serviceEnabled = enabled);
      }
    } catch (_) {}
  }

  Future<void> _openAccessibilitySettings() async {
    try {
      await _channel.invokeMethod<bool>('openAccessibilitySettings');
    } catch (_) {}
  }

  Future<void> _openShein() async {
    try {
      final bool opened =
          await _channel.invokeMethod<bool>('openShein') ?? false;
      if (!opened && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('تعذّر فتح تطبيق شي إن — تأكد من تثبيته على الجهاز'),
          ),
        );
      }
    } catch (_) {}
  }

  Future<void> _openCartUrl() async {
    try {
      final bool opened = await _channel.invokeMethod<bool>(
            'openUrl',
            const <String, dynamic>{'url': _cartTestUrl},
          ) ??
          false;
      if (!opened && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تعذّر فتح رابط السلة في المتصفح')),
        );
      }
    } catch (_) {}
  }

  Future<void> _readTree() async {
    setState(() => _loading = true);
    try {
      final String content =
          await _channel.invokeMethod<String>('readTree') ?? '';
      if (mounted) {
        setState(() => _treeText = content);
      }
    } catch (_) {
      if (mounted) {
        setState(() => _treeText = '');
      }
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  Future<void> _copyTree() async {
    if (_treeText.trim().isEmpty) return;
    await Clipboard.setData(ClipboardData(text: _treeText));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('تم نسخ الشجرة إلى الحافظة')),
    );
  }

  Future<void> _shareTree() async {
    if (_treeText.trim().isEmpty) return;
    try {
      if (_treeText.length <= 60000) {
        await Share.share(_treeText, subject: 'shein_tree.txt');
      } else {
        final Directory dir = await getTemporaryDirectory();
        final File out = File('${dir.path}/shein_tree.txt');
        await out.writeAsString(_treeText);
        await Share.shareXFiles(<XFile>[XFile(out.path)], text: 'shein_tree.txt');
      }
    } catch (_) {
      try {
        final Directory dir = await getTemporaryDirectory();
        final File out = File('${dir.path}/shein_tree.txt');
        await out.writeAsString(_treeText);
        await Share.shareXFiles(<XFile>[XFile(out.path)], text: 'shein_tree.txt');
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('تعذّر مشاركة النتيجة: $e')),
        );
      }
    }
  }

  _ProbeSummary _buildSummary(String raw) {
    final List<String> lines = raw
        .split('\n')
        .map((String l) => l.trim())
        .where((String l) => l.isNotEmpty)
        .toList();
    final bool hasWebView = raw.contains('android.webkit.WebView');
    final List<String> priceExamples = <String>[];

    for (final String line in lines) {
      final List<String> cols = line.split(' | ');
      final String searchable = cols.length >= 5
          ? '${cols[3]} ${cols[4]}'
          : line;
      for (final RegExpMatch m in _priceRegex.allMatches(searchable)) {
        final String? val = m.group(0);
        if (val != null && val.isNotEmpty) {
          priceExamples.add(val);
        }
      }
    }

    return _ProbeSummary(
      nodeCount: lines.length,
      hasWebView: hasWebView,
      priceMatchCount: priceExamples.length,
      firstFiveExamples: priceExamples.take(5).toList(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final bool hasTree = _treeText.trim().isNotEmpty;
    final _ProbeSummary summary = _buildSummary(_treeText);

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('تشخيص شجرة SHEIN'),
          actions: [
            IconButton(
              onPressed: _refreshServiceStatus,
              icon: const Icon(Icons.refresh),
              tooltip: 'تحديث الحالة',
            ),
          ],
        ),
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              width: double.infinity,
              color: Colors.amber.shade700,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: const Text(
                'نسخة تشخيصية — لا تُنشر',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: Colors.white,
                  fontWeight: FontWeight.w900,
                  fontSize: 13,
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 10,
                      ),
                      child: Row(
                        children: [
                          Icon(
                            _serviceEnabled
                                ? Icons.check_circle
                                : Icons.cancel_outlined,
                            color: _serviceEnabled ? Colors.green : Colors.red,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'حالة الخدمة: ${_serviceEnabled ? 'مفعّلة' : 'غير مفعّلة'}',
                              style: const TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 13.5,
                              ),
                            ),
                          ),
                          ElevatedButton(
                            onPressed: _openAccessibilitySettings,
                            child: const Text('تفعيل الخدمة'),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      ElevatedButton.icon(
                        onPressed: _openShein,
                        icon: const Icon(Icons.open_in_new),
                        label: const Text('فتح تطبيق شي إن'),
                      ),
                      ElevatedButton.icon(
                        onPressed: _openCartUrl,
                        icon: const Icon(Icons.shopping_cart_outlined),
                        label: const Text('فتح رابط السلة'),
                      ),
                      FilledButton.icon(
                        onPressed: _loading ? null : _readTree,
                        icon: const Icon(Icons.account_tree_outlined),
                        label: Text(
                          _loading ? 'جارٍ القراءة...' : 'قراءة النتيجة',
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Card(
                    color: Colors.blueGrey.shade50,
                    child: Padding(
                      padding: const EdgeInsets.all(10),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'عدد العقد: ${summary.nodeCount}',
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 12.5,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'يوجد android.webkit.WebView: ${summary.hasWebView ? 'نعم' : 'لا'}',
                            style: const TextStyle(fontSize: 12.5),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'النصوص المطابقة للأسعار: ${summary.priceMatchCount}',
                            style: const TextStyle(fontSize: 12.5),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'أول 5 أمثلة: ${summary.firstFiveExamples.isEmpty ? 'لا يوجد' : summary.firstFiveExamples.join(' ، ')}',
                            style: const TextStyle(fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: hasTree ? _copyTree : null,
                          icon: const Icon(Icons.copy, size: 18),
                          label: const Text('نسخ'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: hasTree ? _shareTree : null,
                          icon: const Icon(Icons.share, size: 18),
                          label: const Text('مشاركة'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                child: Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: Colors.grey.shade100,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: Colors.grey.shade300),
                  ),
                  child: hasTree
                      ? SingleChildScrollView(
                          child: SelectableText(
                            _treeText,
                            textDirection: TextDirection.ltr,
                            style: const TextStyle(
                              fontFamily: 'monospace',
                              fontSize: 11.5,
                              height: 1.4,
                            ),
                          ),
                        )
                      : const Center(
                          child: Text(
                            'لم تُقرأ أي شجرة بعد',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: Colors.black54,
                            ),
                          ),
                        ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ProbeSummary {
  const _ProbeSummary({
    required this.nodeCount,
    required this.hasWebView,
    required this.priceMatchCount,
    required this.firstFiveExamples,
  });

  final int nodeCount;
  final bool hasWebView;
  final int priceMatchCount;
  final List<String> firstFiveExamples;
}
