export type DataProfile = "real" | "synth";
export type UserRole = "ceo" | "ke_toan_truong" | "quan_ly_kho" | "quan_tri_he_thong";
export type ActionStatus = "open" | "in_progress" | "done" | "dismissed";
export type ActionLevel = "canh_bao" | "nghiem_trong";

export interface ApiErrorDetail {
  code: string;
  message: string;
  request_id: string;
}

export interface ApiErrorResponse {
  error: ApiErrorDetail;
}

// ============================================================================
// Auth (/v1/auth/*)
// ============================================================================

export interface LoginRequest {
  username: string;
  password: string;
}

export interface AuthenticatedUserInfo {
  user_id: string;
  username?: string | null;
  display_name: string;
  email?: string | null;
  role: UserRole | string;
  allowed_profiles: DataProfile[];
  must_change_password: boolean;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
  user: AuthenticatedUserInfo;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface ChangePasswordResponse {
  status: string;
  message: string;
}

// ============================================================================
// KPI & Overview (/v1/kpi/*, /v1/overview)
// ============================================================================

export interface SeriesPoint {
  period?: string;
  date?: string;
  label?: string;
  value: number;
  [key: string]: unknown;
}

export interface KpiValueResponse {
  kpi_key: string;
  kpi_name: string;
  value: number;
  unit: string;
  as_of_date: string;
  data_profile: string;
  sql_executed: string;
  warnings: string[];
  cached: boolean;
  series?: SeriesPoint[] | null;
  previous_value?: number | null;
  delta_pct?: number | null;
  series_warning?: string | null;
}

export interface OverviewKpiCard {
  kpi_key: string;
  kpi_name?: string | null;
  unit?: string | null;
  domain: string;
  value?: number | null;
  previous_value?: number | null;
  delta_pct?: number | null;
  series: SeriesPoint[];
  pinned: boolean;
  error?: string | null;
  series_warning?: string | null;
}

export interface AlertItem {
  id: number;
  rule_id?: string | null;
  kpi_key: string;
  severity: string;
  alert_level: string;
  message: string;
  current_value?: number | null;
  threshold_value?: number | null;
  value?: number | null;
  threshold?: number | null;
  is_acknowledged: boolean;
  created_at: string;
  acknowledged_at?: string | null;
  acknowledged_by?: string | null;
  period?: string | null;
  evidence?: Record<string, unknown> | null;
  domain?: string | null;
  escalated_at?: string | null;
  occurrence_count: number;
}

export interface OverviewResponse {
  greeting_title: string;
  data_profile: string;
  as_of_date: string;
  last_alert_job_at?: string | null;
  open_alerts: Record<string, number>;
  open_actions: number;
  kpis: OverviewKpiCard[];
  top_alerts: AlertItem[];
  suggested_questions: string[];
  warnings: string[];
}

// ============================================================================
// Alerts (/v1/alerts/*)
// ============================================================================

export interface AlertListResponse {
  alerts: AlertItem[];
  total: number;
  warnings: string[];
}

export interface AlertAckResponse {
  id: number;
  is_acknowledged: boolean;
  acknowledged_by: string;
  acknowledged_at: string;
}

// ============================================================================
// Chat (/v1/chat)
// ============================================================================

export type ResponseMode =
  | "alert_triage"
  | "scalar_fact"
  | "ranking_table"
  | "kpi_deep_dive"
  | "abstention";

export interface ChatRequest {
  query: string;
  session_id?: string | null;
  data_profile?: DataProfile | null;
}

export type RelatedKpiLevel = "binh_thuong" | "canh_bao" | "nghiem_trong";

export interface RelatedKpiMetric {
  kpi_key: string;
  ten: string;
  value: number;
  unit: string;
  level: RelatedKpiLevel;
}

export interface ChatResponse {
  session_id: string;
  answer: Record<string, unknown>;
  warnings: string[];
  request_id: string;
  standalone_query?: string | null;
  intent?: string | null;
  data_profile: string;
  trace: Array<Record<string, unknown>>;
  kpi_keys: string[];
}

// ============================================================================
// Actions (/v1/actions/*)
// ============================================================================

export interface ActionCreateRequest {
  source_type: "alert" | "chat";
  source_ref: string;
  kpi_key: string;
  level: ActionLevel;
  title: string;
  due_date?: string | null;
  note?: string | null;
}

export interface ActionItem {
  id: number;
  title: string;
  kpi_key: string;
  level: string;
  domain: string;
  source_type: string;
  source_ref: string;
  assigned_role: string;
  status: ActionStatus | string;
  due_date?: string | null;
  note?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  warnings: string[];
}

export interface ActionListResponse {
  actions: ActionItem[];
  total: number;
  warnings: string[];
}

export interface ActionUpdateRequest {
  status?: ActionStatus | null;
  note?: string | null;
}

// ============================================================================
// Pins (/v1/pins/*)
// ============================================================================

export interface PinRequest {
  kpi_key: string;
}

export interface PinItem {
  kpi_key: string;
  position: number;
  created_at: string;
  warnings: string[];
}

export interface PinListResponse {
  pins: PinItem[];
  total: number;
  warnings: string[];
}

export interface PinDeleteResponse {
  deleted: number;
  warnings: string[];
}

// ============================================================================
// Feedback & History (/v1/feedback, /v1/history)
// ============================================================================

export interface FeedbackRequest {
  request_id: string;
  rating: "up" | "down";
  session_id?: string | null;
  comment?: string | null;
}

export interface FeedbackResponse {
  id?: number | null;
  status: string;
  message: string;
}

export interface HistoryTurnItem {
  turn_id: number | string;
  session_id: string;
  query: string;
  answer_summary?: string | null;
  intent?: string | null;
  created_at: string;
}

export interface HistoryListResponse {
  turns: HistoryTurnItem[];
  total: number;
}

export interface HistoryDeleteResponse {
  deleted_count: number;
  status: string;
}

// ============================================================================
// Admin (/v1/admin/*)
// ============================================================================

export interface AdminUserItem {
  user_id: string;
  username: string;
  display_name: string;
  email?: string | null;
  role: UserRole | string;
  allowed_profiles: DataProfile[];
  is_active: boolean;
  must_change_password: boolean;
  failed_login_count: number;
  locked_until?: string | null;
  last_login_at?: string | null;
  password_changed_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminUserListResponse {
  users: AdminUserItem[];
  total: number;
}

export interface AdminUserCreateRequest {
  username: string;
  display_name: string;
  email?: string | null;
  role: UserRole;
  allowed_profiles?: DataProfile[] | null;
  password?: string | null;
  must_change_password?: boolean;
}

export interface AdminUserCreateResponse {
  user: AdminUserItem;
  temporary_password: string;
}

export interface AdminUserUpdateRequest {
  display_name?: string | null;
  email?: string | null;
  role?: UserRole | null;
  allowed_profiles?: DataProfile[] | null;
  is_active?: boolean | null;
}

export interface AdminResetPasswordResponse {
  user_id: string;
  temporary_password: string;
}

export interface AdminRevokeSessionsResponse {
  user_id: string;
  revoked_count: number;
}

export interface AdminSessionItem {
  session_id: number;
  user_id: string;
  username: string;
  display_name: string;
  role: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  client_ip?: string | null;
  user_agent?: string | null;
}

export interface AdminSessionListResponse {
  sessions: AdminSessionItem[];
  total: number;
}

export interface AdminSessionDeleteResponse {
  revoked: boolean;
}

export interface AuthEventItem {
  id: number;
  event_type: string;
  user_id?: string | null;
  username_attempted?: string | null;
  actor_user_id?: string | null;
  detail?: Record<string, unknown> | null;
  client_ip?: string | null;
  created_at: string;
}

export interface AuthEventListResponse {
  events: AuthEventItem[];
  total: number;
}

export interface SimulationStatusResponse {
  last_run_at?: string | null;
  last_status?: string | null;
  last_message?: string | null;
  checksum_file_exists: boolean;
}

export interface SimulationRunResponse {
  status: string;
  tables_generated: number;
  duration_ms: number;
  run_at: string;
  message: string;
}
