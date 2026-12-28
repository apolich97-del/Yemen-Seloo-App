/// IMP-ORDER-V14.9.4E: حاسبة عمولة موظفي الفرز المبسّطة فقط (4 ر.س/قطعة).
/// ملاحظة مهمة (4D.1a الخيار أ):
/// - المندوب يتقاضى حق التوصيل باليمني فقط من إعدادات `app_config/driver_settings`
///   (`baseDeliveryFeeLocal: 1000`, `freeOwnBikeLocal: 1000`, `freeCompanyBikeLocal: 0`,
///   ومكتب الشحن `0`) — لا عمولة `4 ر.س/قطعة` للمناديب أبداً.
/// - حقل تأجيل التوصيل المعتمد على الطلب هو `deliveryDeferred` (وليس `isDeferred`).
/// - لا يوجد بونص للطلبات (>10).
class StaffCommissionCalculator {
  const StaffCommissionCalculator();

  static const double sarPerPiece = 4.0;

  /// يحسب عمولة الفرز المبسّطة بالريال السعودي: 4 ر.س لكل قطعة مفروزة فقط.
  double calculateStaffCommissionSar(int piecesCount) {
    if (piecesCount <= 0) return 0.0;
    return piecesCount * sarPerPiece;
  }

  /// يحسب نقاط التحفيز اليومية لموظف الفرز (10 نقاط لكل قطعة).
  int calculateSortingPoints(int piecesCount) {
    if (piecesCount <= 0) return 0;
    return piecesCount * 10;
  }

  /// يحدد الشارة اليومية بناءً على عدد القطع المفروزة.
  String determineSortingBadge(int piecesCount) {
    if (piecesCount >= 100) return 'gold';
    if (piecesCount >= 50) return 'silver';
    if (piecesCount >= 20) return 'bronze';
    return 'none';
  }
}
