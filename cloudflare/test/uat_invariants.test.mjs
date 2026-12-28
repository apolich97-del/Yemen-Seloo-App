import test from 'node:test';
import assert from 'node:assert/strict';
import { RED_FLAG_QUERY_LIMIT, evaluateRedFlags } from '../ops_cron_core.mjs';
import { generateSecureTrackingToken } from '../../web_portal/src/services/shippingEnrichment.ts';
import { calculateStaffCommissionSar } from '../../web_portal/src/services/staffCommissionCalculator.ts';
let encodeQrMatrix = null;
try {
  ({ encodeQrMatrix } = await import('../../web_portal/src/services/orderInvoicePdf.ts'));
} catch {
  encodeQrMatrix = null;
}

test('UAT Invariant: 4E simplified commission is strictly 4 SAR/piece with zero >10 bonus', () => {
  assert.equal(calculateStaffCommissionSar(0), 0);
  assert.equal(calculateStaffCommissionSar(10), 40);
  assert.equal(calculateStaffCommissionSar(15), 60);
  assert.equal(calculateStaffCommissionSar(100), 400);
});

test('UAT Invariant: 4F Red Flags never auto-freeze and enforce Spark limit <= 50', () => {
  assert.equal(RED_FLAG_QUERY_LIMIT, 50);
  const many = Array.from({ length: 80 }, (_, i) => ({
    id: `ord-${i}`,
    hoursWaiting: 48,
  }));
  const alerts = evaluateRedFlags({ sortingDelays: many });
  assert.equal(alerts.length, 50);
  assert.equal(alerts.every((a) => a.autoFreeze === false), true);
});

test('UAT Invariant: QR encoder scales to Version 2+ for longer URLs', (t) => {
  if (!encodeQrMatrix) return t.skip('jspdf not installed in root node_modules');
  const longUrl = 'https://yemen-seloo-app.web.app/?track=abcdef0123456789abcdef0123456789';
  const matrix = encodeQrMatrix(longUrl);
  assert.ok(matrix.length >= 25);
});

test('UAT Invariant: ISO/IEC 18004 QR matrix has valid 7x7 finder patterns and secure trackingToken', (t) => {
  if (!encodeQrMatrix) return t.skip('jspdf not installed in root node_modules');
  const token = generateSecureTrackingToken();
  assert.ok(token.length >= 36);
  const url = `https://yemen-seloo-app.web.app/?track=${token}`;
  const matrix = encodeQrMatrix(url);
  const size = matrix.length;
  assert.ok(size >= 21 && (size - 17) % 4 === 0);

  // Verify top-left 7x7 finder pattern border & center
  for (let i = 0; i < 7; i++) {
    assert.equal(matrix[0][i], true);
    assert.equal(matrix[6][i], true);
    assert.equal(matrix[i][0], true);
    assert.equal(matrix[i][6], true);
  }
  assert.equal(matrix[3][3], true);
});
