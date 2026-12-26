import type {
  AlertSeverity,
  AmortizationMethod,
  OutlierMetric,
  VehicleType,
} from '../types/erp';

export const DEFAULT_PORTION_PRICE_UZS = 38_000;

export const VEHICLE_CAPACITIES: Record<VehicleType, number> = {
  DAMAS: 7,
  ISUZU: 28,
  BUS: 45,
  TRUCK: 12,
};

export const VEHICLE_TARIFFS_UZS: Record<VehicleType, number> = {
  DAMAS: 180_000,
  ISUZU: 420_000,
  BUS: 680_000,
  TRUCK: 520_000,
};

export function calculateFotTotal(
  workerCount: number,
  hoursPerWorker: number,
  hourlyRate: number,
  bonusFund = 0
): number {
  const safeWorkers = Math.max(0, workerCount);
  const safeHours = Math.max(0, hoursPerWorker);
  const safeRate = Math.max(0, hourlyRate);
  const safeBonus = Math.max(0, bonusFund);
  return Math.round(safeWorkers * safeHours * safeRate + safeBonus);
}

export interface FoodValidationResult {
  deltaFood: number;
  anomalyFlagged: boolean;
  isAfterCutoff: boolean;
  financialRiskSum: number;
  suggestedApprovedPortions: number;
  totalRequestedAmount: number;
}

export function validateFoodOrder(
  requestedPortions: number,
  verifiedWorkers: number,
  portionPrice: number = DEFAULT_PORTION_PRICE_UZS,
  submittedTime = '09:30'
): FoodValidationResult {
  const safeRequested = Math.max(0, Math.round(requestedPortions));
  const safeVerified = Math.max(0, Math.round(verifiedWorkers));
  const deltaFood = safeRequested - safeVerified;
  const anomalyFlagged = deltaFood > 0;
  const [hh, mm] = submittedTime.split(':').map((n) => Number(n) || 0);
  const isAfterCutoff = hh > 10 || (hh === 10 && mm > 0);
  const financialRiskSum = anomalyFlagged ? deltaFood * portionPrice : 0;
  const suggestedApprovedPortions = Math.min(safeRequested, safeVerified);
  return {
    deltaFood,
    anomalyFlagged,
    isAfterCutoff,
    financialRiskSum,
    suggestedApprovedPortions,
    totalRequestedAmount: safeRequested * portionPrice,
  };
}

export function recommendVehicleType(workerCount: number): VehicleType {
  if (workerCount <= 7) return 'DAMAS';
  if (workerCount <= 28) return 'ISUZU';
  return 'BUS';
}

export interface TransportEvaluation {
  recommendedVehicle: VehicleType;
  seatCapacity: number;
  efficiencyPercent: number;
  wasteAnomaly: boolean;
  capacityThresholdExceeded: boolean;
}

export function evaluateTransportEfficiency(
  workerCount: number,
  vehicleType: VehicleType
): TransportEvaluation {
  const safeWorkers = Math.max(0, workerCount);
  const recommendedVehicle = recommendVehicleType(safeWorkers);
  const seatCapacity = VEHICLE_CAPACITIES[vehicleType];
  const rawEfficiency = seatCapacity > 0 ? (safeWorkers / seatCapacity) * 100 : 0;
  const efficiencyPercent = Math.round(Math.min(rawEfficiency, 100) * 10) / 10;
  const capacityThresholdExceeded =
    vehicleType !== 'TRUCK' && seatCapacity > Math.max(7, safeWorkers * 1.2) && safeWorkers > 0;
  const wasteAnomaly = vehicleType !== 'TRUCK' && efficiencyPercent < 65;
  return {
    recommendedVehicle,
    seatCapacity,
    efficiencyPercent,
    wasteAnomaly,
    capacityThresholdExceeded,
  };
}

export interface MaterialVarianceEvaluation {
  varianceQty: number;
  variancePercent: number;
  level: 'OK' | 'WARNING' | 'CRITICAL';
  severity: AlertSeverity;
  requiresPeoApproval: boolean;
  riskSum: number;
}

export function evaluateMaterialVariance(
  requestedQty: number,
  normativeLimit: number,
  unitPrice: number
): MaterialVarianceEvaluation {
  const safeRequested = Math.max(0, requestedQty);
  const safeNorm = Math.max(0, normativeLimit);
  const varianceQty = Math.round((safeRequested - safeNorm) * 100) / 100;
  const variancePercent =
    safeNorm > 0 ? Math.round(((safeRequested - safeNorm) / safeNorm) * 1000) / 10 : safeRequested > 0 ? 100 : 0;

  if (variancePercent > 15) {
    return {
      varianceQty,
      variancePercent,
      level: 'CRITICAL',
      severity: 'CRITICAL',
      requiresPeoApproval: true,
      riskSum: Math.round(Math.max(0, varianceQty) * unitPrice),
    };
  }
  if (variancePercent > 5) {
    return {
      varianceQty,
      variancePercent,
      level: 'WARNING',
      severity: 'MEDIUM',
      requiresPeoApproval: false,
      riskSum: Math.round(Math.max(0, varianceQty) * unitPrice),
    };
  }
  return {
    varianceQty,
    variancePercent,
    level: 'OK',
    severity: 'LOW',
    requiresPeoApproval: false,
    riskSum: 0,
  };
}

export function calculateRbpWriteoff(
  totalAmount: number,
  remainingBalance: number,
  method: AmortizationMethod,
  monthsTotal: number,
  monthlyCompletedM2: number,
  totalProjectAreaM2: number
): { writeoffAmount: number; nextRemaining: number } {
  if (remainingBalance <= 0) {
    return { writeoffAmount: 0, nextRemaining: 0 };
  }
  let raw = 0;
  if (method === 'LINEAR') {
    const safeMonths = Math.max(1, monthsTotal);
    raw = totalAmount / safeMonths;
  } else {
    const safeArea = Math.max(1, totalProjectAreaM2);
    raw = totalAmount * (Math.max(0, monthlyCompletedM2) / safeArea);
  }
  const writeoffAmount = Math.min(remainingBalance, Math.round(raw));
  return {
    writeoffAmount,
    nextRemaining: Math.max(0, Math.round(remainingBalance - writeoffAmount)),
  };
}

export function calculateReconciliation(
  debitParts: {
    fot: number;
    food: number;
    transport: number;
    materials: number;
    rbp: number;
  },
  ks2Credit: number
): { totalDebit: number; totalCredit: number; closingSaldo: number } {
  const totalDebit = Math.round(
    debitParts.fot +
      debitParts.food +
      debitParts.transport +
      debitParts.materials +
      debitParts.rbp
  );
  const totalCredit = Math.round(ks2Credit);
  return {
    totalDebit,
    totalCredit,
    closingSaldo: totalDebit - totalCredit,
  };
}

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export function detectRobustZScoreOutliers(
  items: Array<{ object_id: string; object_name: string; value: number }>,
  metric: string,
  threshold = 2.0
): OutlierMetric[] {
  if (items.length < 3) {
    return items.map((item) => ({
      object_id: item.object_id,
      object_name: item.object_name,
      metric,
      value: Math.round(item.value),
      median: Math.round(item.value),
      z_score: 0,
      is_outlier: false,
    }));
  }
  const vals = items.map((i) => i.value);
  const median = computeMedian(vals);
  const absDevs = vals.map((v) => Math.abs(v - median));
  const mad = computeMedian(absDevs);
  const floorScale = Math.abs(median) * 0.03 || 1;
  const scale = Math.max(1.4826 * mad, floorScale);

  return items.map((item) => {
    const z = (item.value - median) / scale;
    const roundedZ = Math.round(z * 100) / 100;
    return {
      object_id: item.object_id,
      object_name: item.object_name,
      metric,
      value: Math.round(item.value),
      median: Math.round(median),
      z_score: roundedZ,
      is_outlier: Math.abs(roundedZ) >= threshold,
    };
  });
}

export function formatUZS(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;
}

export function formatUZSCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)}K`;
  }
  return `${sign}${Math.round(abs)}`;
}
