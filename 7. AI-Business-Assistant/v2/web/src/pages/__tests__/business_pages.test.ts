import { describe, expect, it } from "vitest";
import type {
  ActionItem,
  AlertItem,
  HistoryTurnItem,
  OverviewKpiCard,
} from "@/lib/types";
import {
  computeOverviewHealth,
  extractAlertEvidence,
  filterActions,
  filterAlerts,
  filterHistoryTurns,
  formatKpiValue,
  getActionStatusMeta,
  normalizeSeries,
} from "@/pages/businessHelpers";

describe("Overview helpers", () => {
  it("formats KPI values null-safely according to unit", () => {
    expect(formatKpiValue(42_850_000_000, "VND")).toBe("42,85 Tỷ ₫");
    expect(formatKpiValue(18.4, "%")).toBe("18,4%");
    expect(formatKpiValue(45, "ngày")).toBe("45 ngày");
    expect(formatKpiValue(null, "VND")).toBe("—");
    expect(formatKpiValue(undefined, "%")).toBe("—");
    expect(formatKpiValue(Number.NaN, "VND")).toBe("—");
  });

  it("computes health summary counts from KPIs and open_alerts", () => {
    const kpis: OverviewKpiCard[] = [
      {
        kpi_key: "revenue_mtd",
        domain: "finance",
        value: 100,
        series: [],
        pinned: true,
      },
      {
        kpi_key: "gross_margin",
        domain: "finance",
        value: 20,
        series: [],
        pinned: false,
      },
      {
        kpi_key: "inventory_days",
        domain: "inventory",
        value: 60,
        series: [],
        pinned: false,
      },
      {
        kpi_key: "broken_kpi",
        domain: "inventory",
        value: null,
        series: [],
        pinned: false,
        error: "Missing data",
      },
    ];

    const summary = computeOverviewHealth(kpis, {
      nghiem_trong: 1,
      canh_bao: 1,
    });

    expect(summary).toEqual({
      ok: 1,
      warning: 1,
      critical: 1,
      total: 4,
    });
  });
});

describe("Alerts helpers", () => {
  const sampleAlerts: AlertItem[] = [
    {
      id: 1,
      kpi_key: "ar_overdue",
      severity: "nghiem_trong",
      alert_level: "nghiem_trong",
      message: "Công nợ quá hạn vượt ngưỡng",
      current_value: 2_500_000_000,
      threshold_value: 1_500_000_000,
      is_acknowledged: false,
      created_at: "2026-11-25T08:00:00Z",
      period: "2026-11",
      occurrence_count: 2,
      evidence: {
        unit: "VND",
        coverage_warning: "Thiếu dữ liệu chi nhánh miền Trung",
        approved_actions: [
          "Gọi nhắc công nợ nhóm khách hàng quá hạn > 30 ngày",
          { title: "Tạm khoá hạn mức tín dụng đại lý vượt trần" },
        ],
        series: [
          { period: "2026-09", value: 1_100_000_000 },
          { period: "2026-10", value: 1_800_000_000 },
          { period: "2026-11", value: 2_500_000_000 },
        ],
      },
    },
    {
      id: 2,
      kpi_key: "inventory_days",
      severity: "warning",
      alert_level: "warning",
      message: "Số ngày tồn kho tăng nhẹ",
      is_acknowledged: true,
      created_at: "2026-11-24T08:00:00Z",
      occurrence_count: 1,
    },
  ];

  it("filters alerts by severity and ack status", () => {
    expect(
      filterAlerts(sampleAlerts, { severity: "all", status: "all" })
    ).toHaveLength(2);
    expect(
      filterAlerts(sampleAlerts, { severity: "critical", status: "all" }).map(
        (a) => a.id
      )
    ).toEqual([1]);
    expect(
      filterAlerts(sampleAlerts, { severity: "warning", status: "acked" }).map(
        (a) => a.id
      )
    ).toEqual([2]);
    expect(
      filterAlerts(sampleAlerts, { severity: "all", status: "unacked" }).map(
        (a) => a.id
      )
    ).toEqual([1]);
  });

  it("extracts alert evidence, unit, approvedActions, and normalizes series with latest flag", () => {
    const ev = extractAlertEvidence(sampleAlerts[0]);
    expect(ev.actualValue).toBe(2_500_000_000);
    expect(ev.thresholdValue).toBe(1_500_000_000);
    expect(ev.periodLabel).toBe("2026-11");
    expect(ev.unit).toBe("VND");
    expect(ev.coverageWarning).toBe("Thiếu dữ liệu chi nhánh miền Trung");
    expect(ev.approvedActions).toEqual([
      "Gọi nhắc công nợ nhóm khách hàng quá hạn > 30 ngày",
      "Tạm khoá hạn mức tín dụng đại lý vượt trần",
    ]);
    expect(ev.series).toEqual([
      { label: "2026-09", value: 1_100_000_000, isLatest: false },
      { label: "2026-10", value: 1_800_000_000, isLatest: false },
      { label: "2026-11", value: 2_500_000_000, isLatest: true },
    ]);

    const emptyEv = extractAlertEvidence(sampleAlerts[1]);
    expect(emptyEv.unit).toBeNull();
    expect(emptyEv.approvedActions).toEqual([]);
  });

  it("handles malformed or empty series safely", () => {
    expect(normalizeSeries(null)).toEqual([]);
    expect(
      normalizeSeries([
        { label: "T1", value: 10 },
        { label: "T2", value: "bad" },
        { date: "T3", value: 30 },
      ])
    ).toEqual([
      { label: "T1", value: 10, isLatest: false },
      { label: "T3", value: 30, isLatest: true },
    ]);
  });
});

describe("Actions helpers", () => {
  const sampleActions: ActionItem[] = [
    {
      id: 10,
      title: "Thu hồi công nợ đại lý A",
      kpi_key: "ar_overdue",
      level: "nghiem_trong",
      domain: "finance",
      source_type: "alert",
      source_ref: "1",
      assigned_role: "ke_toan_truong",
      status: "open",
      created_by: "ceo",
      created_at: "2026-11-25T08:00:00Z",
      updated_at: "2026-11-25T08:00:00Z",
      warnings: [],
    },
    {
      id: 11,
      title: "Kiểm kê kho MDF",
      kpi_key: "inventory_days",
      level: "canh_bao",
      domain: "inventory",
      source_type: "chat",
      source_ref: "c1",
      assigned_role: "quan_ly_kho",
      status: "done",
      created_by: "ceo",
      created_at: "2026-11-24T08:00:00Z",
      updated_at: "2026-11-25T09:00:00Z",
      warnings: [],
    },
  ];

  it("filters actions by status including open/pending and dismissed/cancelled", () => {
    expect(filterActions(sampleActions, "all")).toHaveLength(2);
    expect(filterActions(sampleActions, "open").map((a) => a.id)).toEqual([10]);
    expect(filterActions(sampleActions, "pending").map((a) => a.id)).toEqual([
      10,
    ]);
    expect(filterActions(sampleActions, "done").map((a) => a.id)).toEqual([11]);
  });

  it("returns Vietnamese labels and badge variants for action statuses", () => {
    expect(getActionStatusMeta("open").label).toBe("Chờ xử lý");
    expect(getActionStatusMeta("in_progress").label).toBe("Đang thực hiện");
    expect(getActionStatusMeta("done").label).toBe("Hoàn thành");
    expect(getActionStatusMeta("dismissed").label).toBe("Đã huỷ");
  });
});

describe("History helpers", () => {
  const sampleTurns: HistoryTurnItem[] = [
    {
      turn_id: 1,
      session_id: "s1",
      query: "Doanh thu tháng 11 đạt bao nhiêu?",
      answer_summary: "Doanh thu đạt 42,85 Tỷ ₫",
      intent: "kpi_lookup",
      created_at: "2026-11-25T07:30:00Z",
    },
    {
      turn_id: 2,
      session_id: "s1",
      query: "Top 5 mặt hàng ván MDF tồn kho cao",
      answer_summary: "MDF 17mm chống ẩm dẫn đầu",
      intent: "sql_analysis",
      created_at: "2026-11-25T08:00:00Z",
    },
  ];

  it("filters history turns case-insensitively across query, summary, and intent", () => {
    expect(filterHistoryTurns(sampleTurns, "")).toHaveLength(2);
    expect(filterHistoryTurns(sampleTurns, "mdf").map((t) => t.turn_id)).toEqual(
      [2]
    );
    expect(
      filterHistoryTurns(sampleTurns, "42,85").map((t) => t.turn_id)
    ).toEqual([1]);
    expect(
      filterHistoryTurns(sampleTurns, "sql_analysis").map((t) => t.turn_id)
    ).toEqual([2]);
  });
});
