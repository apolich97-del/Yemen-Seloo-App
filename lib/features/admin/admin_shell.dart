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
import 'wallet_requests_tab.dart';

/// المرحلة 5 — لوحة الإدارة (تعمل على الويب والجوال بنفس الكود).
/// الأدوار: manager / support / shipping / courier / accounting
class AdminShell extends StatefulWidget {
  const AdminShell({super.key});

  @override
  State<AdminShell> createState() => _AdminShellState();
}

/// تحكم تنقّل داخل لوحة الإدارة (تستخدمه لوحة المعلومات للانتقال).
/// يعمل بالاسم لا بالرقم، لأن ترتيب التبويبات يختلف حسب الدور.
class AdminNav extends GetxController {
  final RxString label = 'لوحة المعلومات'.obs;
  void goTo(String name) => label.value = name;
}

class _AdminShellState extends State<AdminShell> {
  late final AdminNav _nav = Get.put(AdminNav(), permanent: false);

  /// تبويبات كل دور: المحاسب، الشحن، خدمة العملاء، المدير.
  static List<_TabDef> _tabsFor(String role) {
    const dash = _TabDef('لوحة المعلومات', Icons.dashboard_outlined);
    const customers = _TabDef('العملاء', Icons.people_outline);
    const orders = _TabDef('الطلبات', Icons.receipt_long_outlined);
    const pays = _TabDef('المدفوعات', Icons.account_balance_wallet_outlined);
    const ops = _TabDef('غرفة المشتريات', Icons.hub_outlined);
    const sorting = _TabDef('الفرز والتوصيل', Icons.qr_code_scanner);
    const control = _TabDef('الرقابة والاستثناءات', Icons.policy_outlined);
    const cardLedger = _TabDef('دفتر البطاقة والأرباح', Icons.credit_card_outlined);
    const reports = _TabDef('التقارير المالية', Icons.analytics_outlined);
    const receipts = _TabDef('إيصال', Icons.qr_code_2_outlined);
    const support = _TabDef('دعم العملاء', Icons.support_agent);
    const ship = _TabDef('الشحن', Icons.local_shipping_outlined);
    const settings = _TabDef('الإعدادات', Icons.settings_outlined);
    const catalog = _TabDef('استوديو الكتالوج', Icons.inventory_2_outlined);
    const reviews = _TabDef('آراء العملاء', Icons.rate_review_outlined);
    const withdrawals = _TabDef('طلبات السحب', Icons.savings_outlined);
    const alerts = _TabDef('تنبيهات الدفع', Icons.campaign_outlined);
    const audit = _TabDef('سجل المحذوفات', Icons.history_edu_outlined);
    switch (role) {
      case 'accounting':
        return [pays, sorting, control, reports, receipts, orders, customers];
      case 'shipping':
        return [ship, ops, sorting, control, orders, alerts];
      case 'courier':
        return [sorting, control, ship, orders];
      case 'support':
        return [support, sorting, control, ops, orders, alerts, receipts, customers];
      case 'marketer':
        // مسوّق الكتالوج: الاستوديو والطلبات فقط — بلا مدفوعات أو إعدادات أو فريق.
        return [catalog, orders];
      default:
        return [dash, ops, sorting, control, cardLedger, orders, customers, catalog, pays, reports, receipts, withdrawals, reviews, support, alerts, ship, audit, settings];
    }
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
      final tabs = _tabsFor(auth.role);
      final wanted = _nav.label.value;
      final found = tabs.indexWhere((t) => t.label == wanted);
      final idx = (found < 0 ? 0 : found).clamp(0, tabs.length - 1);
      final body = switch (tabs[idx].label) {
        'لوحة المعلومات' => const DashboardTab(),
        'العملاء' => const CustomersTab(),
        'الطلبات' => const OrdersTab(),
        'المدفوعات' => const PaymentsTab(),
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
                onDestinationSelected: (i) => _nav.label.value = tabs[i].label,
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
                child: Text(auth.role,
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
                    onTap: () => _nav.label.value = tabs[i].label,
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
