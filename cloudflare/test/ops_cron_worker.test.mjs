import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEndOfShiftReport,
  buildRedFlagAlertId,
  buildSortingLeaderboard,
  calculateSortingPoints,
  determineSortingBadge,
  evaluateRedFlags,
} from '../ops_cron_core.mjs';

test('evaluateRedFlags detects all 3 thresholds and never auto-freezes', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  const alerts = evaluateRedFlags({
    sortingDelays: [
      { id: 'ord-1', orderNo: '101', hoursWaiting: 25 },
      { id: 'ord-2', orderNo: '102', hoursWaiting: 12 },
    ],
    driverCustodies: [
      { id: 'drv-1', driverName: 'علي', custodySar: 5500 },
      { id: 'drv-2', driverName: 'سالم', custodySar: 4900 },
    ],
    customerDelays: [
      { id: 'ord-3', orderNo: '103', daysDelayed: 4 },
      { id: 'ord-4', orderNo: '104', daysDelayed: 2 },
    ],
    now,
  });

  assert.equal(alerts.length, 3);
  assert.equal(alerts.every((a) => a.autoFreeze === false), true);
  assert.equal(alerts[0].alertId, 'redflag_sorting_delay_ord-1_2026-12-27');
  assert.equal(alerts[1].alertId, 'redflag_driver_custody_drv-1_2026-12-27');
  assert.equal(alerts[2].alertId, 'redflag_customer_delay_ord-3_2026-12-27');
});

test('buildRedFlagAlertId is deterministic per type, entity, and day', () => {
  const id1 = buildRedFlagAlertId('sorting_delay', 'ord-99', '2026-12-27');
  const id2 = buildRedFlagAlertId('sorting_delay', 'ord-99', '2026-12-27');
  const id3 = buildRedFlagAlertId('sorting_delay', 'ord-99', '2026-12-28');
  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
});

test('buildEndOfShiftReport formats Arabic summary and targets admin, cs_manager, dispatch_manager', () => {
  const report = buildEndOfShiftReport({
    dateKey: '2026-12-27',
    sortedPieces: 120,
    resolvedTickets: 14,
    deliveredOrders: 35,
  });
  assert.equal(report.dedupeDocId, 'end_of_shift_2026-12-27');
  assert.ok(report.body.includes('120'));
  assert.ok(report.body.includes('14'));
  assert.ok(report.body.includes('35'));
  assert.deepEqual(report.targetRoles, ['admin', 'cs_manager', 'dispatch_manager']);
});

test('4E gamification helpers compute points, badges, and leaderboard', () => {
  assert.equal(calculateSortingPoints(15), 150);
  assert.equal(determineSortingBadge(105), 'gold');
  assert.equal(determineSortingBadge(55), 'silver');
  assert.equal(determineSortingBadge(25), 'bronze');
  assert.equal(determineSortingBadge(5), 'none');

  const board = buildSortingLeaderboard([
    { staffId: 's1', staffName: 'A', piecesCount: 25 },
    { staffId: 's2', staffName: 'B', piecesCount: 110 },
  ]);
  assert.equal(board[0].staffId, 's2');
  assert.equal(board[0].badge, 'gold');
});

test('evaluateRedFlags enforces 50-item Spark limit per category', () => {
  const manyDelays = Array.from({ length: 65 }, (_, i) => ({
    id: `ord-${i}`,
    hoursWaiting: 30,
  }));
  const alerts = evaluateRedFlags({ sortingDelays: manyDelays });
  assert.equal(alerts.length, 50);
});
