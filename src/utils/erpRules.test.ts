import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFotTotal,
  validateFoodOrder,
  recommendVehicleType,
  evaluateTransportEfficiency,
  evaluateMaterialVariance,
  calculateRbpWriteoff,
  calculateReconciliation,
  detectRobustZScoreOutliers,
} from './erpRules';

test('calculateFotTotal computes direct labor plus bonus accurately', () => {
  assert.equal(calculateFotTotal(40, 8, 25_000, 500_000), 8_500_000);
  assert.equal(calculateFotTotal(0, 8, 25_000, 0), 0);
});

test('validateFoodOrder flags excess portions and late submissions', () => {
  const flagged = validateFoodOrder(60, 42, 38_000, '09:45');
  assert.equal(flagged.deltaFood, 18);
  assert.equal(flagged.anomalyFlagged, true);
  assert.equal(flagged.isAfterCutoff, false);
  assert.equal(flagged.financialRiskSum, 18 * 38_000);
  assert.equal(flagged.suggestedApprovedPortions, 42);

  const valid = validateFoodOrder(40, 42, 38_000, '10:15');
  assert.equal(valid.deltaFood, -2);
  assert.equal(valid.anomalyFlagged, false);
  assert.equal(valid.isAfterCutoff, true);
  assert.equal(valid.financialRiskSum, 0);
});

test('recommendVehicleType and evaluateTransportEfficiency match capacity rules', () => {
  assert.equal(recommendVehicleType(6), 'DAMAS');
  assert.equal(recommendVehicleType(20), 'ISUZU');
  assert.equal(recommendVehicleType(35), 'BUS');

  const waste = evaluateTransportEfficiency(10, 'BUS');
  assert.equal(waste.recommendedVehicle, 'ISUZU');
  assert.equal(waste.wasteAnomaly, true);
  assert.equal(waste.capacityThresholdExceeded, true);

  const optimal = evaluateTransportEfficiency(26, 'ISUZU');
  assert.equal(optimal.wasteAnomaly, false);
  assert.ok(optimal.efficiencyPercent >= 85);
});

test('evaluateMaterialVariance enforces 5% warning and 15% PEO block thresholds', () => {
  const ok = evaluateMaterialVariance(102, 100, 50_000);
  assert.equal(ok.level, 'OK');
  assert.equal(ok.requiresPeoApproval, false);

  const warn = evaluateMaterialVariance(110, 100, 50_000);
  assert.equal(warn.level, 'WARNING');
  assert.equal(warn.requiresPeoApproval, false);
  assert.equal(warn.riskSum, 500_000);

  const crit = evaluateMaterialVariance(125, 100, 50_000);
  assert.equal(crit.level, 'CRITICAL');
  assert.equal(crit.requiresPeoApproval, true);
  assert.equal(crit.riskSum, 1_250_000);
});

test('calculateRbpWriteoff supports linear and percentage-of-completion schedules', () => {
  const lin = calculateRbpWriteoff(120_000_000, 100_000_000, 'LINEAR', 12, 0, 10_000);
  assert.equal(lin.writeoffAmount, 10_000_000);
  assert.equal(lin.nextRemaining, 90_000_000);

  const poc = calculateRbpWriteoff(
    200_000_000,
    50_000_000,
    'PERCENTAGE_OF_COMPLETION',
    10,
    1_500,
    10_000
  );
  assert.equal(poc.writeoffAmount, 30_000_000);
  assert.equal(poc.nextRemaining, 20_000_000);

  const capped = calculateRbpWriteoff(200_000_000, 5_000_000, 'LINEAR', 10, 0, 10_000);
  assert.equal(capped.writeoffAmount, 5_000_000);
  assert.equal(capped.nextRemaining, 0);
});

test('calculateReconciliation produces Debit, Credit, and closing Saldo', () => {
  const rec = calculateReconciliation(
    { fot: 100, food: 20, transport: 10, materials: 50, rbp: 15 },
    180
  );
  assert.equal(rec.totalDebit, 195);
  assert.equal(rec.totalCredit, 180);
  assert.equal(rec.closingSaldo, 15);
});

test('detectRobustZScoreOutliers identifies abnormal unit cost spikes', () => {
  const result = detectRobustZScoreOutliers(
    [
      { object_id: 'a', object_name: 'A', value: 420_000 },
      { object_id: 'b', object_name: 'B', value: 430_000 },
      { object_id: 'c', object_name: 'C', value: 425_000 },
      { object_id: 'd', object_name: 'D', value: 440_000 },
      { object_id: 'e', object_name: 'E', value: 680_000 },
    ],
    'cost_per_m2',
    2.5
  );
  const flagged = result.filter((r) => r.is_outlier);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].object_id, 'e');
});
