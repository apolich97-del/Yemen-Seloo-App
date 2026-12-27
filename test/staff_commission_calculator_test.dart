import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo_app/core/services/staff_commission_calculator.dart';

void main() {
  const calc = StaffCommissionCalculator();

  group('4E Simplified Staff Commission (4 SAR/piece)', () {
    test('0 pieces returns 0 SAR', () {
      expect(calc.calculateStaffCommissionSar(0), 0.0);
    });

    test('15 pieces returns 60 SAR with no >10 orders bonus', () {
      expect(calc.calculateStaffCommissionSar(15), 60.0);
    });
  });

  group('4D.1 Driver Fee Calculator', () {
    test('paid delivery returns 1000 standard or 1500 extended', () {
      final standard = calc.calculateDriverFee(
        isFreeDelivery: false,
        bikeOwnership: 'own',
      );
      expect(standard.feeLocal, 1000.0);

      final extended = calc.calculateDriverFee(
        isFreeDelivery: false,
        bikeOwnership: 'company',
        isExtendedZone: true,
      );
      expect(extended.feeLocal, 1500.0);
    });

    test('free delivery with own bike returns 1000 fixed', () {
      final res = calc.calculateDriverFee(
        isFreeDelivery: true,
        bikeOwnership: 'own',
      );
      expect(res.feeLocal, 1000.0);
    });

    test('free delivery with company bike uses driver_fees_settings policy', () {
      final res = calc.calculateDriverFee(
        isFreeDelivery: true,
        bikeOwnership: 'company',
        settings: const DriverFeesSettings(freeDeliveryCompanyBikeFee: 650),
      );
      expect(res.feeLocal, 650.0);
    });

    test('deferred delivery returns 0 fee and preserves lostFreeDelivery flag', () {
      final res = calc.calculateDriverFee(
        isFreeDelivery: true,
        bikeOwnership: 'own',
        isDeferred: true,
        lostFreeDelivery: true,
      );
      expect(res.feeLocal, 0.0);
      expect(res.isDeferred, true);
      expect(res.lostFreeDelivery, true);
    });
  });
}
