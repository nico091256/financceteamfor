export type UserRole =
  | 'BRIGADIR'
  | 'HR_OFFICER'
  | 'WORK_COORDINATOR'
  | 'SITE_SUPERINTENDENT'
  | 'DEPUTY_HEAD_OF_DEPT'
  | 'FINANCE_AND_CFO';

export type ShiftType = 'DAY' | 'NIGHT' | 'HOLIDAY' | 'OVERTIME';
export type TimesheetStatus = 'DRAFT' | 'SUBMITTED' | 'HR_APPROVED' | 'REJECTED';
export type FoodOrderStatus = 'PENDING' | 'APPROVED' | 'ANOMALY_FLAGGED' | 'DELIVERED';
export type VehicleType = 'DAMAS' | 'ISUZU' | 'BUS' | 'TRUCK';
export type TransportStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'COMPLETED';
export type MaterialUnit = 'kg' | 'm2' | 'dona' | 'qop';
export type MaterialStatus = 'PENDING' | 'APPROVED' | 'LIMIT_EXCEEDED' | 'DISPATCHED';
export type AmortizationMethod = 'LINEAR' | 'PERCENTAGE_OF_COMPLETION';
export type ReconciliationStatus = 'DRAFT' | 'DEPUTY_VERIFIED' | 'SIGNED' | 'CONFLICT';
export type AlertSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type ModuleOrigin =
  | 'TABEL'
  | 'FOOD'
  | 'TRANSPORT'
  | 'MATERIAL'
  | 'RBP'
  | 'RECONCILIATION';

export type Lang = 'uz' | 'en';

export interface ProjectObject {
  id: string;
  name: string;
  code: string;
  district: string;
  total_area_m2: number;
  completed_area_m2: number;
  monthly_completed_m2: number;
  budget_allocated: number;
  ks2_accepted_total: number;
  status: 'ACTIVE' | 'COMPLETING' | 'PLANNED';
  created_at: string;
}

export interface ErpUser {
  id: string;
  full_name: string;
  phone: string;
  role: UserRole;
  object_id: string | null;
  pinfl: string | null;
  is_active: boolean;
}

export interface Worker {
  id: string;
  full_name: string;
  pinfl: string;
  specialty: string;
  brigadir_id: string;
  object_id: string;
  hourly_rate: number;
}

export interface Timesheet {
  id: string;
  object_id: string;
  brigadir_id: string;
  brigadir_name: string;
  date: string;
  shift_type: ShiftType;
  hours_per_worker: number;
  avg_hourly_rate: number;
  bonus_fund: number;
  total_workers_reported: number;
  total_workers_verified: number | null;
  status: TimesheetStatus;
  hr_verifier_id: string | null;
  note?: string;
  created_at: string;
}

export interface FoodOrder {
  id: string;
  object_id: string;
  brigadir_id: string;
  brigadir_name: string;
  order_date: string;
  submitted_time: string;
  requested_portions: number;
  approved_portions: number | null;
  portion_price: number;
  total_amount: number;
  verified_workers_ref: number;
  delta_food: number;
  status: FoodOrderStatus;
  coordinator_id: string | null;
  coordinator_note?: string;
}

export interface TransportOrder {
  id: string;
  object_id: string;
  brigadir_id: string;
  brigadir_name: string;
  request_date: string;
  worker_count: number;
  vehicle_type: VehicleType;
  recommended_vehicle: VehicleType;
  seat_capacity: number;
  efficiency_percent: number;
  route_description: string;
  pooled: boolean;
  cost: number;
  waiting_penalty: number;
  status: TransportStatus;
  superintendent_id: string | null;
}

export interface MaterialRequest {
  id: string;
  object_id: string;
  brigadir_id: string;
  brigadir_name: string;
  material_sku: string;
  material_name: string;
  unit: MaterialUnit;
  request_date: string;
  requested_quantity: number;
  normative_limit: number;
  approved_quantity: number | null;
  unit_price: number;
  variance_percent: number;
  status: MaterialStatus;
  superintendent_id: string | null;
  peo_note?: string;
  ttn_matched: boolean;
  ks2_matched: boolean;
}

export interface RbpAccount {
  id: string;
  object_id: string;
  expense_name: string;
  account_code: string;
  total_amount: number;
  amortized_amount: number;
  remaining_balance: number;
  start_date: string;
  end_date: string;
  months_total: number;
  amortization_method: AmortizationMethod;
  approved_by_deputy: boolean;
  last_writeoff_amount: number;
}

export interface ReconciliationAct {
  id: string;
  object_id: string;
  period_start: string;
  period_end: string;
  debit_fot: number;
  debit_food: number;
  debit_transport: number;
  debit_materials: number;
  debit_rbp: number;
  total_debit: number;
  total_credit: number;
  closing_saldo: number;
  three_way_match_rate: number;
  status: ReconciliationStatus;
  deputy_id: string | null;
  comment?: string;
  created_at: string;
}

export interface AiAuditAlert {
  id: string;
  object_id: string;
  module_origin: ModuleOrigin;
  severity: AlertSeverity;
  title_uz: string;
  title_en: string;
  description_uz: string;
  description_en: string;
  financial_risk_sum: number;
  is_resolved: boolean;
  resolved_by: string | null;
  resolution_note?: string;
  created_at: string;
}

export interface ErpDatabase {
  projects_objects: ProjectObject[];
  users: ErpUser[];
  workers: Worker[];
  timesheets: Timesheet[];
  food_orders: FoodOrder[];
  transport_orders: TransportOrder[];
  material_requests: MaterialRequest[];
  rbp_accounts: RbpAccount[];
  reconciliation_acts: ReconciliationAct[];
  ai_audit_alerts: AiAuditAlert[];
}

export interface ErpSummary {
  total_budget: number;
  total_fot: number;
  total_food: number;
  total_transport: number;
  total_materials: number;
  total_rbp_amortized: number;
  total_rbp_remaining: number;
  total_spend: number;
  total_ks2: number;
  net_saldo: number;
  workers_reported: number;
  workers_verified: number;
  ghost_workers_blocked: number;
  active_risk_sum: number;
  resolved_risk_sum: number;
  unresolved_alerts_count: number;
  avg_cost_per_m2: number;
  outliers: OutlierMetric[];
}

export interface OutlierMetric {
  object_id: string;
  object_name: string;
  metric: string;
  value: number;
  median: number;
  z_score: number;
  is_outlier: boolean;
}
