import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';
import 'customers_tab.dart';
import 'dashboard_tab.dart';
import 'financial_reports_tab.dart';
import 'manager_finance_tab.dart';
import 'purchasing_ops_tab.dart';
import 'sorting_fulfillment_tab.dart';
import 'executive_control_tab.dart';
import 'orders_tab.dart';
import 'payments_tab.dart';
import 'receipts_tab.dart';
import 'support_tab.dart';
import 'settings_tab.dart';
import 'shipping_tab.dart';
import '../catalog/presentation/catalog_studio_tab.dart';
import 'alerts_tab.dart';
import 'audit_tab.dart';
import 'reviews_tab.dart';
import '../guide/staff_guide_screen.dart';
import '../v3/screens/v3_operations_hub_screen.dart';
import 'wallet_requests_tab.dart';

/// المرحلة 5 — لوحة الإدارة (تعمل على الويب والجوال بنفس الكود).
/// الأدوار: manager / support / shipping / courier / accounting
class AdminShell extends StatefulWidget {
  const AdminShell({super.key});

  @override
  State<AdminShell> createState() => _AdminShellState();
}

/// تحكم تنقّل داخل لوحة الإدارة مع دعم التوجيه لتبويب فرعي ومرشح مرحلة.
class AdminNav extends GetxController {
  final RxString label = 'لوحة المعلومات'.obs;
  final RxInt subTab = (-1).obs;
  final RxString stageFilter = ''.obs;
  final RxInt navNonce = 0.obs;

  void goTo(String name, {int tab = -1, String filter = ''}) {
    subTab.value = tab;
    stageFilter.value = filter;
    label.value = name;
    navNonce.value++;
  }
}

class _AdminShellState extends State<AdminShell> {
  late final AdminNav _nav = Get.put(AdminNav(), permanent: false);

  static const _dash = _TabDef('لوحة المعلومات', Icons.dashboard_outlined);
  static const _customers = _TabDef('العملاء', Icons.people_outline);
  static const _orders = _TabDef('الطلبات', Icons.receipt_long_outlined);
  static const _pays = _TabDef('المدفوعات', Icons.account_balance_wallet_outlined);
  static const _ops = _TabDef('غرفة المشتريات', Icons.hub_outlined);
  static const _v3Ops = _TabDef('عمليات V3.1', Icons.rocket_launch_outlined);
  static const _sorting = _TabDef('الفرز والتوصيل', Icons.qr_code_scanner);
  static const _control = _TabDef('الرقابة والاستثناءات', Icons.policy_outlined);
  static const _cardLedger = _TabDef('دفتر البطاقة والأرباح', Icons.credit_card_outlined);
  static const _reports = _TabDef('التقارير المالية', Icons.analytics_outlined);
  static const _receipts = _TabDef('إيصال', Icons.qr_code_2_outlined);
  static const _support = _TabDef('دعم العملاء', Icons.support_agent);
  static const _ship = _TabDef('الشحن', Icons.local_shipping_outlined);
  static const _settings = _TabDef('الإعدادات', Icons.settings_outlined);
  static const _catalog = _TabDef('استوديو الكتالوج', Icons.inventory_2_outlined);
  static const _reviews = _TabDef('آراء العملاء', Icons.rate_review_outlined);
  static const _withdrawals = _TabDef('طلبات السحب', Icons.savings_outlined);
  static const _alerts = _TabDef('تنبيهات الدفع', Icons.campaign_outlined);
  static const _audit = _TabDef('سجل المحذوفات', Icons.history_edu_outlined);
  static const _guide = _TabDef('دليل العمل', Icons.menu_book_outlined);

  static const List<_TabDef> _allManagerTabs = [
    _dash, _v3Ops, _ops, _sorting, _control, _cardLedger, _orders, _customers,
    _catalog, _pays, _reports, _receipts, _withdrawals, _reviews,
    _support, _alerts, _ship, _audit, _guide, _settings,
  ];

  static List<_TabDef> _tabsForSingleRole(String role) => switch (role) {
        'manager' || 'owner' => _allManagerTabs,
        'support' => [_support, _orders, _customers, _alerts, _receipts, _ops, _sorting, _control, _guide],
        'marketer' => [_catalog, _orders, _dash, _guide],
        'couponer' => [_v3Ops, _ops, _guide],
        'divider' => [_v3Ops, _ops, _orders, _control, _guide],
        'uploader' => [_v3Ops, _ops, _orders, _control, _guide],
        'shipping' => [_ops, _ship, _sorting, _control, _orders, _alerts, _guide],
        'sorter' => [_v3Ops, _sorting, _ops, _control, _guide],
        'consolidator' => [_v3Ops, _sorting, _ops, _control, _orders, _guide],
        'gov_shipping' => [_sorting, _ship, _orders, _control, _guide],
        'courier' => [_v3Ops, _sorting, _ship, _orders, _control, _guide],
        'accounting' => [_v3Ops, _pays, _reports, _receipts, _withdrawals, _orders, _customers, _sorting, _control, _guide],
        _ => [_orders],
      };

  static List<_TabDef> _tabsForRoles(AuthService auth) {
    if (auth.isManager) return _allManagerTabs;
    final seen = <String>{};
    final out = <_TabDef>[];
    for (final r in auth.roles) {
      for (final t in _tabsForSingleRole(r)) {
        if (seen.add(t.label)) out.add(t);
      }
    }
    return out.isEmpty ? [_orders] : out;
  }

  @override
  Widget build(BuildContext context) {
    final auth = Get.find<AuthService>();
    return Obx(() {
      if (!auth.isStaff) {
        return Scaffold(
          appBar: AppBar(title: const Text('لوحة الإدارة')),
          body: Center(
            child: Text('هذه اللوحة مخصصة لحسابات الفريق فقط',
                style: TextStyle(fontSize: 13, color: T.muted)),
          ),
        );
      }
      final wide = MediaQuery.of(context).size.width >= 900;
      final tabs = _tabsForRoles(auth);
      final wanted = _nav.label.value;
      final found = tabs.indexWhere((t) => t.label == wanted);
      final idx = (found < 0 ? 0 : found).clamp(0, tabs.length - 1);
      final body = switch (tabs[idx].label) {
        'لوحة المعلومات' => const DashboardTab(),
        'العملاء' => const CustomersTab(),
        'الطلبات' => const OrdersTab(),
        'المدفوعات' => const PaymentsTab(),
        'عمليات V3.1' => const V3OperationsHubScreen(),
        'غرفة المشتريات' => const PurchasingOpsTab(),
        'الفرز والتوصيل' => const SortingFulfillmentTab(),
        'الرقابة والاستثناءات' => const ExecutiveControlTab(),
        'دفتر البطاقة والأرباح' => const ManagerFinanceTab(),
        'التقارير المالية' => const FinancialReportsTab(),
        'إيصال' => const ReceiptsTab(),
        'دعم العملاء' => const AdminSupportTab(),
        'الشحن' => const ShippingTab(),
        'استوديو الكتالوج' => const CatalogStudioTab(),
        'آراء العملاء' => const AdminReviewsTab(),
        'طلبات السحب' => const WalletRequestsTab(),
        'تنبيهات الدفع' => const AlertsTab(),
        'سجل المحذوفات' => const AuditTab(),
        'دليل العمل' => const StaffGuideScreen(),
        _ => const SettingsTab(),
      };
      if (wide) {
        return Scaffold(
          body: Row(
            children: [
              NavigationRail(
                extended: true,
                selectedIndex: idx,
                backgroundColor: T.card,
                indicatorColor: AppColors.primary.withOpacity(.12),
                onDestinationSelected: (i) => _nav.goTo(tabs[i].label),
                leading: const Padding(
                  padding: EdgeInsets.symmetric(vertical: 20),
                  child: Text('يمن سيلو · إدارة',
                      style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
                ),
                destinations: tabs
                    .map((t) => NavigationRailDestination(
                          icon: Icon(t.icon),
                          label: Text(t.label),
                        ))
                    .toList(),
              ),
              const VerticalDivider(width: 1),
              Expanded(child: body),
            ],
          ),
        );
      }
      return Scaffold(
        appBar: AppBar(
          title: Text(tabs[idx].label),
          actions: [
            Padding(
              padding: const EdgeInsets.only(left: 12),
              child: Center(
                child: Text(auth.roleLabelAr,
                    style: TextStyle(fontSize: 11, color: T.muted)),
              ),
            ),
          ],
        ),
        body: body,
        // شريط سفلي قابل للتمرير أفقياً حتى لا تنكسر أسماء التبويبات
        bottomNavigationBar: Container(
          color: T.surface,
          child: SafeArea(
            top: false,
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
              child: Row(
                children: List.generate(tabs.length, (i) {
                  final active = i == idx;
                  return InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () => _nav.goTo(tabs[i].label),
                    child: Container(
                      margin: const EdgeInsets.symmetric(horizontal: 3),
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 7),
                      decoration: BoxDecoration(
                        color: active
                            ? AppColors.primary.withOpacity(.14)
                            : Colors.transparent,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                            color: active ? AppColors.primary : T.border),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(tabs[i].icon,
                              size: 17,
                              color: active ? AppColors.primary : T.muted),
                          const SizedBox(width: 5),
                          Text(tabs[i].label,
                              maxLines: 1,
                              softWrap: false,
                              overflow: TextOverflow.fade,
                              style: TextStyle(
                                  fontSize: 11,
                                  fontWeight:
                                      active ? FontWeight.w900 : FontWeight.w600,
                                  color: active ? AppColors.primary : T.muted)),
                        ],
                      ),
                    ),
                  );
                }),
              ),
            ),
          ),
        ),
      );
    });
  }
}

class _TabDef {
  final String label;
  final IconData icon;
  const _TabDef(this.label, this.icon);
}
