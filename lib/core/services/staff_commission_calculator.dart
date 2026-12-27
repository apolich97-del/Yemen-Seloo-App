class DriverFeesSettings {
  final double paidDeliveryStandardFee;
  final double paidDeliveryExtendedFee;
  final double freeDeliveryOwnBikeFee;
  final double freeDeliveryCompanyBikeFee;

  const DriverFeesSettings({
    this.paidDeliveryStandardFee = 1000,
    this.paidDeliveryExtendedFee = 1500,
    this.freeDeliveryOwnBikeFee = 1000,
    this.freeDeliveryCompanyBikeFee = 500,
  });
}

class DriverFeeResult {
  final double feeLocal;
  final bool isDeferred;
  final bool lostFreeDelivery;

  const DriverFeeResult({
    required this.feeLocal,
    required this.isDeferred,
    required this.lostFreeDelivery,
  });
}

class StaffCommissionCalculator {
  const StaffCommissionCalculator();

  static const double sarPerPiece = 4.0;

  /// 4E Simplified Commission: 4 SAR per piece only (no >10 orders bonus).
  double calculateStaffCommissionSar(int piecesCount) {
    if (piecesCount <= 0) return 0.0;
    return piecesCount * sarPerPiece;
  }

  /// 4D.1 Driver Fee Calculator.
  DriverFeeResult calculateDriverFee({
    required bool isFreeDelivery,
    required String bikeOwnership, // 'own' | 'company'
    bool isExtendedZone = false,
    bool isDeferred = false,
    bool lostFreeDelivery = false,
    DriverFeesSettings settings = const DriverFeesSettings(),
  }) {
    if (isDeferred) {
      return DriverFeeResult(
        feeLocal: 0.0,
        isDeferred: true,
        lostFreeDelivery: lostFreeDelivery,
      );
    }

    if (!isFreeDelivery || lostFreeDelivery) {
      return DriverFeeResult(
        feeLocal: isExtendedZone
            ? settings.paidDeliveryExtendedFee
            : settings.paidDeliveryStandardFee,
        isDeferred: false,
        lostFreeDelivery: lostFreeDelivery,
      );
    }

    final normalizedBike = bikeOwnership.trim().toLowerCase();
    final fee = normalizedBike == 'own'
        ? settings.freeDeliveryOwnBikeFee
        : settings.freeDeliveryCompanyBikeFee;

    return DriverFeeResult(
      feeLocal: fee,
      isDeferred: false,
      lostFreeDelivery: false,
    );
  }
}
