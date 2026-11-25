import type {
  ActionItem,
  ActionLevel,
  ActionStatus,
  AlertItem,
  HistoryTurnItem,
  OverviewKpiCard,
} from "@/lib/types";
import { formatPct, formatVnd } from "@/lib/utils";

export interface HealthSummaryCounts {
  ok: number;
  warning: number;
  critical: number;
  total: number;
}

export interface NormalizedSeriesPoint {
  label: string;
  value: number;
  isLatest: boolean;
}

export interface AlertEvidenceData {
  series: NormalizedSeriesPoint[];
  coverageWarning: string | null;
  actualValue: number | null;
  thresholdValue: number | null;
  periodLabel: string | null;
  unit: string | null;
  approvedActions: string[];
}

export type AlertSeverityFilter = "all" | "critical" | "warning";
export type AlertStatusFilter = "all" | "unacked" | "acked";
export type ActionStatusFilter = "all" | ActionStatus;

export const ACTION_STATUS_META: Record<
  string,
  { label: string; variant: "outline" | "warning" | "success" | "secondary" }
> = {
  open: { label: "Chờ xử lý", variant: "outline" },
  pending: { label: "Chờ xử lý", variant: "outline" },
  in_progress: { label: "Đang thực hiện", variant: "warning" },
  done: { label: "Hoàn thành", variant: "success" },
  dismissed: { label: "Đã huỷ", variant: "secondary" },
  cancelled: { label: "Đã huỷ", variant: "secondary" },
};

export function getActionStatusMeta(status: string | null | undefined) {
  const key = (status ?? "").toLowerCase();
  return (
    ACTION_STATUS_META[key] ?? {
      label: status || "—",
      variant: "outline" as const,
    }
  );
}

/**
 * Format a KPI numeric value according to its unit in Vietnamese locale.
 * Returns "—" for null, undefined, or non-finite values.
 */
export function formatKpiValue(
  value: number | null | undefined,
  unit?: string | null
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }

  const normalizedUnit = (unit ?? "").trim().toLowerCase();
  if (
    normalizedUnit === "vnd" ||
    normalizedUnit === "đ" ||
    normalizedUnit === "₫" ||
    normalizedUnit.includes("vnd") ||
    normalizedUnit.includes("đồng")
  ) {
    return formatVnd(value);
  }

  if (
    normalizedUnit === "%" ||
    normalizedUnit === "pct" ||
    normalizedUnit.includes("phần trăm") ||
    normalizedUnit.includes("tỷ lệ")
  ) {
    return formatPct(value);
  }

  const formatted = new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 2,
  }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function isCriticalSeverity(severity: string | null | undefined): boolean {
  const s = (severity ?? "").trim().toLowerCase();
  return s === "critical" || s === "nghiem_trong";
}

export function isWarningSeverity(severity: string | null | undefined): boolean {
  const s = (severity ?? "").trim().toLowerCase();
  return s === "warning" || s === "canh_bao";
}

export function toActionLevel(severity: string | null | undefined): ActionLevel {
  return isCriticalSeverity(severity) ? "nghiem_trong" : "canh_bao";
}

/**
 * Compute Overview health counts (Đạt / Cảnh báo / Nguy cấp) from KPIs and open_alerts.
 */
export function computeOverviewHealth(
  kpis: OverviewKpiCard[] | null | undefined,
  openAlerts: Record<string, number> | null | undefined
): HealthSummaryCounts {
  const list = kpis ?? [];
  const alertsMap = openAlerts ?? {};

  const critical =
    (alertsMap.nghiem_trong ?? 0) + (alertsMap.critical ?? 0);
  const warning =
    (alertsMap.canh_bao ?? 0) + (alertsMap.warning ?? 0);

  const errorCount = list.filter((k) => Boolean(k.error)).length;
  const issueKpis = Math.min(list.length, critical + warning + errorCount);
  const ok = Math.max(0, list.length - issueKpis);

  return {
    ok,
    warning,
    critical,
    total: list.length,
  };
}

/**
 * Normalize raw SeriesPoint[] into chart-ready points, filtering out non-finite values.
 */
export function normalizeSeries(
  series: unknown
): NormalizedSeriesPoint[] {
  if (!Array.isArray(series)) {
    return [];
  }

  const valid: Array<{ label: string; value: number }> = [];
  for (let i = 0; i < series.length; i += 1) {
    const item = series[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const rawVal = rec.value ?? rec.y ?? rec.amount;
    const numVal = typeof rawVal === "number" ? rawVal : Number(rawVal);
    if (!Number.isFinite(numVal)) continue;

    const rawLabel = rec.period ?? rec.date ?? rec.label ?? rec.x ?? `#${i + 1}`;
    valid.push({
      label: String(rawLabel),
      value: numVal,
    });
  }

  return valid.map((pt, idx) => ({
    ...pt,
    isLatest: idx === valid.length - 1,
  }));
}

/**
 * Extract normalized evidence fields from an AlertItem.
 */
export function extractAlertEvidence(alert: AlertItem): AlertEvidenceData {
  const ev = (alert.evidence ?? {}) as Record<string, unknown>;

  const rawActual = alert.current_value ?? alert.value ?? ev.actual_value ?? ev.value;
  const actualValue =
    typeof rawActual === "number" && Number.isFinite(rawActual)
      ? rawActual
      : null;

  const rawThreshold =
    alert.threshold_value ?? alert.threshold ?? ev.threshold_value ?? ev.threshold;
  const thresholdValue =
    typeof rawThreshold === "number" && Number.isFinite(rawThreshold)
      ? rawThreshold
      : null;

  const periodCandidate = alert.period ?? ev.period ?? ev.as_of_date;
  const periodLabel =
    typeof periodCandidate === "string" && periodCandidate.trim()
      ? periodCandidate.trim()
      : null;

  const rawCov = ev.coverage_warning ?? ev.series_warning ?? ev.warning;
  const coverageWarning =
    typeof rawCov === "string" && rawCov.trim() ? rawCov.trim() : null;

  const rawUnit = ev.unit;
  const unit =
    typeof rawUnit === "string" && rawUnit.trim() ? rawUnit.trim() : null;

  const rawApproved = Array.isArray(ev.approved_actions) ? ev.approved_actions : [];
  const approvedActions: string[] = [];
  for (const entry of rawApproved) {
    if (typeof entry === "string" && entry.trim()) {
      approvedActions.push(entry.trim());
    } else if (entry && typeof entry === "object") {
      const rec = entry as Record<string, unknown>;
      const text = rec.title ?? rec.label ?? rec.name;
      if (typeof text === "string" && text.trim()) {
        approvedActions.push(text.trim());
      }
    }
  }

  const series = normalizeSeries(ev.series ?? ev.points ?? ev.history);

  return {
    series,
    coverageWarning,
    actualValue,
    thresholdValue,
    periodLabel,
    unit,
    approvedActions,
  };
}

/**
 * Filter alerts by severity ("all" | "critical" | "warning") and ack status ("all" | "unacked" | "acked").
 */
export function filterAlerts(
  alerts: AlertItem[] | null | undefined,
  filters: {
    severity: AlertSeverityFilter;
    status: AlertStatusFilter;
  }
): AlertItem[] {
  if (!Array.isArray(alerts)) return [];

  return alerts.filter((item) => {
    const sev = item.severity || item.alert_level;
    if (filters.severity === "critical" && !isCriticalSeverity(sev)) {
      return false;
    }
    if (filters.severity === "warning" && !isWarningSeverity(sev)) {
      return false;
    }
    if (filters.status === "unacked" && item.is_acknowledged) {
      return false;
    }
    if (filters.status === "acked" && !item.is_acknowledged) {
      return false;
    }
    return true;
  });
}

/**
 * Filter actions by status ("all" or specific status).
 */
export function filterActions(
  actions: ActionItem[] | null | undefined,
  status: string
): ActionItem[] {
  if (!Array.isArray(actions)) return [];
  if (!status || status === "all") return actions;

  const normalized = status.toLowerCase();
  return actions.filter((item) => {
    const itemStatus = (item.status ?? "").toLowerCase();
    if (normalized === "pending" || normalized === "open") {
      return itemStatus === "open" || itemStatus === "pending";
    }
    if (normalized === "cancelled" || normalized === "dismissed") {
      return itemStatus === "dismissed" || itemStatus === "cancelled";
    }
    return itemStatus === normalized;
  });
}

/**
 * Filter query history turns by search string across query, answer_summary, and intent.
 */
export function filterHistoryTurns(
  turns: HistoryTurnItem[] | null | undefined,
  searchQuery: string
): HistoryTurnItem[] {
  if (!Array.isArray(turns)) return [];
  const q = searchQuery.trim().toLowerCase();
  if (!q) return turns;

  return turns.filter((turn) => {
    const haystacks = [turn.query, turn.answer_summary ?? "", turn.intent ?? ""];
    return haystacks.some((text) => text.toLowerCase().includes(q));
  });
}
