import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/services/staff_commission_calculator.dart';

void main() {
  const calc = StaffCommissionCalculator();

  group('4E StaffCommissionCalculator (sorting only — 4 SAR/piece, no >10 bonus)', () {
    test('zero or negative pieces returns 0', () {
      expect(calc.calculateStaffCommissionSar(0), 0.0);
      expect(calc.calculateStaffCommissionSar(-5), 0.0);
    });

    test('computes strictly 4 SAR per piece without >10 bonus', () {
      expect(calc.calculateStaffCommissionSar(1), 4.0);
      expect(calc.calculateStaffCommissionSar(10), 40.0);
      expect(calc.calculateStaffCommissionSar(11), 44.0);
      expect(calc.calculateStaffCommissionSar(25), 100.0);
    });

    test('computes gamification points and badges accurately', () {
      expect(calc.calculateSortingPoints(15), 150);
      expect(calc.determineSortingBadge(10), 'none');
      expect(calc.determineSortingBadge(20), 'bronze');
      expect(calc.determineSortingBadge(50), 'silver');
      expect(calc.determineSortingBadge(100), 'gold');
    });
  });
}
