import type {
  ActionLevel,
  AdminSessionItem,
  AdminUserItem,
  AuthEventItem,
  DataProfile,
  RelatedKpiLevel,
  ResponseMode,
  UserRole,
} from "@/lib/types";
import {
  formatKpiValue,
  normalizeSeries,
  type NormalizedSeriesPoint,
} from "@/pages/businessHelpers";

// ============================================================================
// Chat Helpers
// ============================================================================

export interface ChatFigureItem {
  key?: string;
  name: string;
  value: number | null;
  unit?: string | null;
  asOf?: string | null;
}

export interface ChatAnomaly {
  period?: string | null;
  severity?: string | null;
  reason: string;
}

export interface ChatApprovedAction {
  kpiKey: string | null;
  level: ActionLevel;
  title: string;
}

export interface ChatAdviceGroup {
  kpiKey: string | null;
  level: ActionLevel;
  actions: string[];
  disclaimer: string | null;
}

export interface ChatCitation {
  citationId: number | string;
  source: string;
  headingPath: string;
  snippet: string;
}

export interface ChatExplanation {
  ten?: string;
  kpi_key?: string;
  cong_thuc?: string;
  y_nghia?: string;
  narrative?: string;
}

export interface ChatRelatedKpiItem {
  kpiKey: string;
  name: string;
  value: number;
  unit: string;
  level: RelatedKpiLevel;
}

export interface ParsedChatAnswer {
  responseMode: ResponseMode;
  suggestedQuestions: string[];
  summary: string;
  figures: ChatFigureItem[];
  tableRows: Array<Record<string, unknown>>;
  series: NormalizedSeriesPoint[];
  chartUnit: string | null;
  trendSummary: string | null;
  relatedKpis: ChatRelatedKpiItem[];
  anomalies: ChatAnomaly[];
  adviceGroups: ChatAdviceGroup[];
  approvedActions: ChatApprovedAction[];
  explanation: ChatExplanation | null;
  sql: string | null;
  citations: ChatCitation[];
  confidencePct: number | null;
  agentRoute: string | null;
  kpiKeys: string[];
  disclaimers: string[];
}

const VALID_RESPONSE_MODES = new Set<string>([
  "alert_triage",
  "scalar_fact",
  "ranking_table",
  "kpi_deep_dive",
  "abstention",
]);

/**
 * Infer ResponseMode for legacy chat turns that omit `answer.response_mode`.
 */
export function inferResponseMode(params: {
  rawResponseMode?: unknown;
  intent?: string | null;
  tableRows: Array<Record<string, unknown>>;
  figures: ChatFigureItem[];
  series: NormalizedSeriesPoint[];
  explanation: ChatExplanation | null;
  citations: ChatCitation[];
  adviceGroups: ChatAdviceGroup[];
  suggestedQuestions: string[];
}): ResponseMode {
  if (
    typeof params.rawResponseMode === "string" &&
    VALID_RESPONSE_MODES.has(params.rawResponseMode)
  ) {
    return params.rawResponseMode as ResponseMode;
  }

  if (
    params.intent === "alert" ||
    (params.tableRows.length > 0 &&
      params.tableRows.every((r) => "kpi_key" in r && "muc_do" in r))
  ) {
    return "alert_triage";
  }

  if (params.intent === "blocked") {
    return "abstention";
  }

  if (params.tableRows.length > 1) {
    return "ranking_table";
  }

  if (
    params.series.length > 0 ||
    params.explanation !== null ||
    params.citations.length > 0 ||
    params.adviceGroups.length > 0
  ) {
    return "kpi_deep_dive";
  }

  if (
    params.suggestedQuestions.length > 0 &&
    params.figures.length === 0 &&
    params.tableRows.length === 0
  ) {
    return "abstention";
  }

  if (params.figures.length > 0) {
    return "scalar_fact";
  }

  return "kpi_deep_dive";
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function normalizeLevel(val: unknown): ActionLevel {
  const s = typeof val === "string" ? val.trim().toLowerCase() : "";
  return s === "nghiem_trong" || s === "critical" ? "nghiem_trong" : "canh_bao";
}

function normalizeRelatedKpiLevel(val: unknown): RelatedKpiLevel {
  const s = typeof val === "string" ? val.trim().toLowerCase() : "";
  if (s === "nghiem_trong" || s === "critical") return "nghiem_trong";
  if (s === "canh_bao" || s === "warning") return "canh_bao";
  return "binh_thuong";
}

export function formatRelatedKpiValue(
  value: number | null | undefined,
  unit: string | null | undefined
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  const normUnit = (unit ?? "").trim().toLowerCase();
  const isPctUnit =
    normUnit === "%" ||
    normUnit === "pct" ||
    normUnit.includes("phần trăm") ||
    normUnit.includes("tỷ lệ");
  const normalizedVal = isPctUnit && Math.abs(value) <= 1.0 ? value * 100.0 : value;
  return formatKpiValue(normalizedVal, unit);
}

function extractTableRows(answer: Record<string, unknown>): Array<Record<string, unknown>> {
  const rawTable = answer.table;
  if (Array.isArray(rawTable)) {
    return rawTable.filter((row): row is Record<string, unknown> => asRecord(row) !== null);
  }
  const tableObj = asRecord(rawTable);
  if (tableObj && Array.isArray(tableObj.rows)) {
    const cols = Array.isArray(tableObj.columns)
      ? tableObj.columns.map((c) => String(c))
      : null;
    return tableObj.rows
      .map((row): Record<string, unknown> | null => {
        if (asRecord(row)) return row as Record<string, unknown>;
        if (Array.isArray(row) && cols) {
          const mapped: Record<string, unknown> = {};
          cols.forEach((col, idx) => {
            mapped[col] = row[idx];
          });
          return mapped;
        }
        return null;
      })
      .filter((row): row is Record<string, unknown> => row !== null);
  }
  return [];
}

/**
 * Parse a raw ChatResponse.answer payload into normalized UI blocks.
 */
export function parseChatAnswer(
  answer: Record<string, unknown> | string | null | undefined,
  opts?: {
    responseKpiKeys?: string[];
    intent?: string | null;
    trace?: Array<Record<string, unknown>>;
  }
): ParsedChatAnswer {
  if (typeof answer === "string") {
    return {
      responseMode: "kpi_deep_dive",
      suggestedQuestions: [],
      summary: answer,
      figures: [],
      tableRows: [],
      series: [],
      chartUnit: null,
      trendSummary: null,
      relatedKpis: [],
      anomalies: [],
      adviceGroups: [],
      approvedActions: [],
      explanation: null,
      sql: null,
      citations: [],
      confidencePct: null,
      agentRoute: opts?.intent ?? null,
      kpiKeys: Array.from(new Set((opts?.responseKpiKeys ?? []).filter(Boolean))),
      disclaimers: [],
    };
  }

  const obj = asRecord(answer) ?? {};

  const summaryRaw = obj.summary ?? obj.text ?? obj.message ?? "";
  const summary = typeof summaryRaw === "string" ? summaryRaw : String(summaryRaw ?? "");

  // Figures
  const rawFigures = Array.isArray(obj.figures) ? obj.figures : [];
  const figures: ChatFigureItem[] = [];
  for (const item of rawFigures) {
    const rec = asRecord(item);
    if (!rec) continue;
    const rawVal = rec.value;
    const numVal =
      typeof rawVal === "number" && Number.isFinite(rawVal)
        ? rawVal
        : typeof rawVal === "string" && rawVal.trim() !== "" && Number.isFinite(Number(rawVal))
          ? Number(rawVal)
          : null;
    figures.push({
      key: typeof rec.key === "string" ? rec.key : undefined,
      name: typeof rec.name === "string" && rec.name ? rec.name : "Chỉ số",
      value: numVal,
      unit: typeof rec.unit === "string" ? rec.unit : null,
      asOf: typeof rec.as_of === "string" ? rec.as_of : null,
    });
  }

  // Table rows
  const tableRows = extractTableRows(obj);

  // Series (from trend.series, evidence.series, chart.series, or top-level series)
  const trendObj = asRecord(obj.trend);
  const evidenceObj = asRecord(obj.evidence);
  const chartObj = asRecord(obj.chart);
  const rawSeries =
    trendObj?.series ??
    evidenceObj?.series ??
    chartObj?.series ??
    obj.series ??
    [];
  const series = normalizeSeries(rawSeries);
  const chartUnit =
    (typeof chartObj?.unit === "string" ? chartObj.unit : null) ??
    (typeof evidenceObj?.unit === "string" ? evidenceObj.unit : null) ??
    figures.find((f) => f.unit)?.unit ??
    null;

  const trendSummary =
    typeof trendObj?.summary_text === "string" && trendObj.summary_text.trim()
      ? trendObj.summary_text
      : null;

  // Related KPIs in the same topic cluster
  const rawRelatedKpis = Array.isArray(trendObj?.related_kpis)
    ? trendObj.related_kpis
    : [];
  const relatedKpis: ChatRelatedKpiItem[] = [];
  for (const item of rawRelatedKpis) {
    const rec = asRecord(item);
    if (!rec) continue;
    const kpiKey = typeof rec.kpi_key === "string" ? rec.kpi_key.trim() : "";
    if (!kpiKey) continue;
    const rawVal = rec.value;
    const numVal =
      typeof rawVal === "number" && Number.isFinite(rawVal)
        ? rawVal
        : typeof rawVal === "string" && rawVal.trim() !== "" && Number.isFinite(Number(rawVal))
          ? Number(rawVal)
          : null;
    if (numVal === null) continue;
    const name =
      (typeof rec.ten === "string" && rec.ten.trim() ? rec.ten.trim() : null) ??
      (typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : null) ??
      kpiKey;
    const unit = typeof rec.unit === "string" ? rec.unit : "";
    relatedKpis.push({
      kpiKey,
      name,
      value: numVal,
      unit,
      level: normalizeRelatedKpiLevel(rec.level),
    });
  }

  // Anomalies
  const rawAnomalies = Array.isArray(trendObj?.anomalies)
    ? trendObj.anomalies
    : Array.isArray(obj.anomalies)
      ? obj.anomalies
      : [];
  const anomalies: ChatAnomaly[] = [];
  for (const item of rawAnomalies) {
    const rec = asRecord(item);
    if (!rec) continue;
    const reason = typeof rec.reason === "string" ? rec.reason : String(rec.message ?? "");
    if (!reason) continue;
    anomalies.push({
      period: typeof rec.period === "string" ? rec.period : null,
      severity: typeof rec.severity === "string" ? rec.severity : null,
      reason,
    });
  }

  // Advice & approved actions
  const rawAdvice = Array.isArray(obj.advice) ? obj.advice : [];
  const adviceGroups: ChatAdviceGroup[] = [];
  const approvedActions: ChatApprovedAction[] = [];
  const seenActionTitles = new Set<string>();
  const disclaimers: string[] = [];

  for (const item of rawAdvice) {
    const rec = asRecord(item);
    if (!rec) continue;
    const kpiKey = typeof rec.kpi_key === "string" && rec.kpi_key ? rec.kpi_key : null;
    const level = normalizeLevel(rec.level);
    const actions = Array.isArray(rec.actions)
      ? rec.actions.map((a) => String(a).trim()).filter(Boolean)
      : [];
    const disclaimer =
      typeof rec.disclaimer === "string" && rec.disclaimer.trim()
        ? rec.disclaimer.trim()
        : null;
    if (disclaimer && !disclaimers.includes(disclaimer)) {
      disclaimers.push(disclaimer);
    }
    adviceGroups.push({ kpiKey, level, actions, disclaimer });
    for (const title of actions) {
      if (!seenActionTitles.has(title)) {
        seenActionTitles.add(title);
        approvedActions.push({ kpiKey, level, title });
      }
    }
  }

  if (Array.isArray(obj.approved_actions)) {
    for (const item of obj.approved_actions) {
      let title = "";
      let kpiKey: string | null = null;
      let level: ActionLevel = "canh_bao";
      if (typeof item === "string") {
        title = item.trim();
      } else {
        const rec = asRecord(item);
        if (rec) {
          title = String(rec.title ?? rec.action ?? "").trim();
          kpiKey = typeof rec.kpi_key === "string" ? rec.kpi_key : null;
          level = normalizeLevel(rec.level);
        }
      }
      if (title && !seenActionTitles.has(title)) {
        seenActionTitles.add(title);
        approvedActions.push({ kpiKey, level, title });
      }
    }
  }

  if (Array.isArray(obj.disclaimers)) {
    for (const d of obj.disclaimers) {
      const text = typeof d === "string" ? d.trim() : "";
      if (text && !disclaimers.includes(text)) {
        disclaimers.push(text);
      }
    }
  }

  // Explanation
  const expObj = asRecord(obj.explanation);
  const explanation: ChatExplanation | null = expObj
    ? {
        ten: typeof expObj.ten === "string" ? expObj.ten : undefined,
        kpi_key: typeof expObj.kpi_key === "string" ? expObj.kpi_key : undefined,
        cong_thuc: typeof expObj.cong_thuc === "string" ? expObj.cong_thuc : undefined,
        y_nghia: typeof expObj.y_nghia === "string" ? expObj.y_nghia : undefined,
        narrative: typeof expObj.narrative === "string" ? expObj.narrative : undefined,
      }
    : null;

  // SQL
  let sql: string | null = null;
  if (typeof obj.sql === "string" && obj.sql.trim()) {
    sql = obj.sql.trim();
  } else {
    const sqlObj = asRecord(obj.sql);
    if (sqlObj && typeof sqlObj.sql === "string" && sqlObj.sql.trim()) {
      sql = sqlObj.sql.trim();
    }
  }

  // Citations / RAG sources
  const rawSources = Array.isArray(obj.sources)
    ? obj.sources
    : Array.isArray(obj.citations)
      ? obj.citations
      : [];
  const citations: ChatCitation[] = [];
  rawSources.forEach((item, idx) => {
    const rec = asRecord(item);
    if (!rec) return;
    citations.push({
      citationId:
        typeof rec.citation_id === "number" || typeof rec.citation_id === "string"
          ? rec.citation_id
          : idx + 1,
      source: typeof rec.source === "string" && rec.source ? rec.source : "Tài liệu nội bộ",
      headingPath: typeof rec.heading_path === "string" ? rec.heading_path : "",
      snippet: typeof rec.snippet === "string" ? rec.snippet : "",
    });
  });

  // Confidence
  let confidencePct: number | null = null;
  if (typeof obj.confidence === "number" && Number.isFinite(obj.confidence)) {
    confidencePct =
      obj.confidence <= 1
        ? Math.round(obj.confidence * 100)
        : Math.round(obj.confidence);
  }

  // Agent / Route badge
  let agentRoute: string | null =
    (typeof obj.agent === "string" && obj.agent.trim() ? obj.agent.trim() : null) ??
    (typeof obj.route === "string" && obj.route.trim() ? obj.route.trim() : null) ??
    (opts?.intent && opts.intent.trim() ? opts.intent.trim() : null);

  if (!agentRoute && Array.isArray(opts?.trace) && opts.trace.length > 0) {
    const nodes = opts.trace
      .map((t) => (typeof t?.node === "string" ? t.node : null))
      .filter((n): n is string => Boolean(n));
    if (nodes.length > 0) {
      agentRoute = nodes[nodes.length - 1];
    }
  }

  // Suggested questions (for abstention / follow-up chips)
  const rawSuggested = Array.isArray(obj.suggested_questions)
    ? obj.suggested_questions
    : [];
  const suggestedQuestions = Array.from(
    new Set(
      rawSuggested
        .map((q) => (typeof q === "string" ? q.trim() : ""))
        .filter(Boolean)
    )
  );

  // KPI keys deduplication
  const rawKpis: string[] = [
    ...(opts?.responseKpiKeys ?? []),
    ...(Array.isArray(obj.kpi_keys) ? obj.kpi_keys.map(String) : []),
    ...figures.map((f) => f.key ?? ""),
    ...adviceGroups.map((g) => g.kpiKey ?? ""),
    ...tableRows.map((r) => (typeof r.kpi_key === "string" ? r.kpi_key : "")),
  ];
  const kpiKeys = Array.from(new Set(rawKpis.map((k) => k.trim()).filter(Boolean)));

  const responseMode = inferResponseMode({
    rawResponseMode: obj.response_mode,
    intent: opts?.intent,
    tableRows,
    figures,
    series,
    explanation,
    citations,
    adviceGroups,
    suggestedQuestions,
  });

  return {
    responseMode,
    suggestedQuestions,
    summary,
    figures,
    tableRows,
    series,
    chartUnit,
    trendSummary,
    relatedKpis,
    anomalies,
    adviceGroups,
    approvedActions,
    explanation,
    sql,
    citations,
    confidencePct,
    agentRoute,
    kpiKeys,
    disclaimers,
  };
}

const ROLE_FALLBACK_QUESTIONS: Record<string, string[]> = {
  ceo: [
    "Tổng dư nợ ngắn hạn tại các ngân hàng hiện tại là bao nhiêu?",
    "Dòng tiền ròng của công ty trong các tháng gần đây diễn biến như thế nào?",
    "Những chỉ số nào đang có cảnh báo nghiêm trọng?",
  ],
  ke_toan_truong: [
    "Dư nợ ngắn hạn và tỷ lệ sử dụng hạn mức tín dụng hiện tại là bao nhiêu?",
    "Tổng giá trị phải thu khách hàng và giá trị phải trả nhà cung cấp chênh lệch thế nào?",
    "Những chỉ số nào đang có cảnh báo nghiêm trọng?",
  ],
  quan_ly_kho: [
    "Top 10 mã hàng tồn theo giá trị",
    "Tổng số lượng hàng tồn kho tại các kho hiện nay là bao nhiêu?",
    "Giá trị tồn kho thay đổi thế nào trong 6 tháng gần đây?",
  ],
};

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw =
    typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * Serialize table rows to UTF-8 BOM CSV for Excel-compatible download.
 */
export function buildCsvContent(rows: Array<Record<string, unknown>>): string {
  if (!rows || rows.length === 0) return "";
  const columns = Object.keys(rows[0]);
  if (columns.length === 0) return "";
  const header = columns.map(escapeCsvCell).join(",");
  const lines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(row[col])).join(",")
  );
  return `\uFEFF${[header, ...lines].join("\r\n")}`;
}

export function buildQuickAskChips(
  role: string | undefined,
  overviewQuestions?: string[] | null
): string[] {
  const fromOverview = (overviewQuestions ?? [])
    .map((q) => q.trim())
    .filter(Boolean);
  if (fromOverview.length > 0) {
    return Array.from(new Set(fromOverview)).slice(0, 4);
  }
  const key = (role ?? "").toLowerCase();
  return ROLE_FALLBACK_QUESTIONS[key] ?? ROLE_FALLBACK_QUESTIONS.ceo;
}

export function resolveInitialChatQuery(params: {
  qParam?: string | null;
  kpiParam?: string | null;
  dashboardParam?: string | null;
  kpiName?: string | null;
}): string {
  const q = params.qParam?.trim();
  if (q) return q;

  const kpi = params.kpiParam?.trim();
  if (kpi) {
    const label = params.kpiName?.trim() || kpi;
    return `Phân tích chi tiết chỉ số ${label} (${kpi}), xu hướng gần đây và các cảnh báo liên quan.`;
  }

  const dash = params.dashboardParam?.trim();
  if (dash) {
    return `Tóm tắt tình hình tổng quan điều hành (${dash}) và các điểm cần lưu ý.`;
  }

  return "";
}

// ============================================================================
// Admin Helpers
// ============================================================================

export const ROLE_OPTIONS: UserRole[] = [
  "ceo",
  "ke_toan_truong",
  "quan_ly_kho",
  "quan_tri_he_thong",
];

export const PROFILE_OPTIONS: DataProfile[] = ["real", "synth"];

export const AUTH_EVENT_TYPES: string[] = [
  "login_success",
  "login_failed",
  "account_locked",
  "logout",
  "session_expired",
  "password_changed",
  "password_reset_by_admin",
  "user_created",
  "user_updated",
  "role_changed",
  "profiles_changed",
  "user_disabled",
  "user_enabled",
  "sessions_revoked",
  "simulation_triggered",
];

export interface AdminUserStatusMeta {
  code: "inactive" | "locked" | "active";
  label: string;
  variant: "secondary" | "warning" | "success";
}

export function getAdminUserStatus(
  user: Pick<AdminUserItem, "is_active" | "locked_until">,
  now: Date = new Date()
): AdminUserStatusMeta {
  if (!user.is_active) {
    return { code: "inactive", label: "Vô hiệu", variant: "secondary" };
  }
  if (user.locked_until) {
    const lockDate = new Date(user.locked_until);
    if (Number.isNaN(lockDate.getTime()) || lockDate.getTime() > now.getTime()) {
      return { code: "locked", label: "Bị khoá", variant: "warning" };
    }
  }
  return { code: "active", label: "Hoạt động", variant: "success" };
}

export function canModifyTargetUser(
  currentUserId: string | null | undefined,
  targetUserId: string | null | undefined
): { isSelf: boolean; canChangeRole: boolean; canChangeActive: boolean } {
  const isSelf = Boolean(currentUserId && targetUserId && currentUserId === targetUserId);
  return {
    isSelf,
    canChangeRole: !isSelf,
    canChangeActive: !isSelf,
  };
}

export function formatAllowedProfiles(
  profiles: Array<DataProfile | string> | null | undefined
): string {
  if (!profiles || profiles.length === 0) return "—";
  return profiles
    .map((p) => (p === "real" ? "Thực tế" : p === "synth" ? "Mô phỏng" : String(p)))
    .join(", ");
}

export function filterAdminSessions(
  sessions: AdminSessionItem[],
  opts: { activeOnly?: boolean; q?: string },
  now: Date = new Date()
): AdminSessionItem[] {
  const query = (opts.q ?? "").trim().toLowerCase();
  return sessions.filter((sess) => {
    if (opts.activeOnly) {
      const exp = new Date(sess.expires_at);
      if (!Number.isNaN(exp.getTime()) && exp.getTime() <= now.getTime()) {
        return false;
      }
    }
    if (query) {
      const hay = `${sess.username} ${sess.display_name} ${sess.client_ip ?? ""}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function formatAuthEventDetail(
  detail: Record<string, unknown> | string | null | undefined
): string {
  if (!detail) return "—";
  if (typeof detail === "string") return detail.trim() || "—";
  const entries = Object.entries(detail);
  if (entries.length === 0) return "—";
  return JSON.stringify(detail);
}

export function filterAuthEvents(
  events: AuthEventItem[],
  opts: { eventType?: string; q?: string }
): AuthEventItem[] {
  const eventType = (opts.eventType ?? "").trim();
  const query = (opts.q ?? "").trim().toLowerCase();

  return events.filter((ev) => {
    if (eventType && eventType !== "all" && ev.event_type !== eventType) {
      return false;
    }
    if (query) {
      const detailText = formatAuthEventDetail(ev.detail).toLowerCase();
      const hay = [
        ev.event_type,
        ev.user_id ?? "",
        ev.username_attempted ?? "",
        ev.actor_user_id ?? "",
        ev.client_ip ?? "",
        detailText,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}
