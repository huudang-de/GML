import { describe, expect, it } from "vitest";
import type { AdminSessionItem, AuthEventItem } from "@/lib/types";
import {
  buildQuickAskChips,
  canModifyTargetUser,
  filterAdminSessions,
  filterAuthEvents,
  formatAllowedProfiles,
  formatAuthEventDetail,
  formatRelatedKpiValue,
  getAdminUserStatus,
  parseChatAnswer,
  resolveInitialChatQuery,
} from "@/pages/chatAndAdminHelpers";

describe("Chat helpers", () => {
  it("parses structured assistant answer with figures, chart series, anomalies, advice, SQL, and citations", () => {
    const parsed = parseChatAnswer(
      {
        summary: "Doanh thu tháng 11 đạt 42,85 Tỷ ₫.",
        agent: "sql_analyst",
        confidence: 0.92,
        figures: [
          {
            key: "revenue_mtd",
            name: "Doanh thu thuần",
            value: 42_850_000_000,
            unit: "VND",
            as_of: "2026-11-25",
          },
        ],
        table: [{ "Kỳ": "2026-11", "Giá trị": 42_850_000_000 }],
        trend: {
          summary_text: "Tăng trưởng ổn định 3 tháng liên tiếp.",
          series: [
            { period: "2026-09", value: 38_000_000_000 },
            { period: "2026-10", value: 40_100_000_000 },
            { period: "2026-11", value: 42_850_000_000 },
          ],
          anomalies: [
            {
              period: "2026-10",
              severity: "warning",
              reason: "Chiết khấu tăng nhẹ ở kênh dự án",
            },
          ],
        },
        advice: [
          {
            kpi_key: "revenue_mtd",
            level: "canh_bao",
            actions: [
              "Rà soát đơn hàng dự án tháng 12",
              "Đẩy mạnh thu hồi công nợ đến hạn",
            ],
            disclaimer: "Gợi ý tham khảo từ quy tắc nghiệp vụ",
          },
        ],
        sql: "SELECT * FROM mart.revenue_monthly LIMIT 12",
        sources: [
          {
            citation_id: 1,
            source: "Quy chế tài chính 2026",
            heading_path: "Chương 2 > Doanh thu",
            snippet: "Ghi nhận doanh thu theo ngày giao hàng.",
          },
        ],
      },
      { responseKpiKeys: ["revenue_mtd"], intent: "metric_query" }
    );

    expect(parsed.summary).toBe("Doanh thu tháng 11 đạt 42,85 Tỷ ₫.");
    expect(parsed.agentRoute).toBe("sql_analyst");
    expect(parsed.confidencePct).toBe(92);
    expect(parsed.figures).toHaveLength(1);
    expect(parsed.tableRows).toHaveLength(1);
    expect(parsed.series).toHaveLength(3);
    expect(parsed.series[2].isLatest).toBe(true);
    expect(parsed.chartUnit).toBe("VND");
    expect(parsed.anomalies).toHaveLength(1);
    expect(parsed.approvedActions).toEqual([
      {
        kpiKey: "revenue_mtd",
        level: "canh_bao",
        title: "Rà soát đơn hàng dự án tháng 12",
      },
      {
        kpiKey: "revenue_mtd",
        level: "canh_bao",
        title: "Đẩy mạnh thu hồi công nợ đến hạn",
      },
    ]);
    expect(parsed.sql).toBe("SELECT * FROM mart.revenue_monthly LIMIT 12");
    expect(parsed.citations).toHaveLength(1);
    expect(parsed.kpiKeys).toEqual(["revenue_mtd"]);
    expect(parsed.disclaimers).toEqual(["Gợi ý tham khảo từ quy tắc nghiệp vụ"]);
  });

  it("handles evidence.series and string/object approved_actions without duplicates", () => {
    const parsed = parseChatAnswer({
      summary: "Cảnh báo tồn kho.",
      evidence: {
        unit: "ngày",
        series: [
          { period: "2026-10", value: 45 },
          { period: "2026-11", value: 62 },
        ],
      },
      approved_actions: [
        "Giảm nhập nguyên liệu ván MDF",
        { title: "Giảm nhập nguyên liệu ván MDF", kpi_key: "inventory_days" },
        { title: "Xả hàng tồn chậm luân chuyển", kpi_key: "inventory_days", level: "nghiem_trong" },
      ],
    });

    expect(parsed.series).toHaveLength(2);
    expect(parsed.chartUnit).toBe("ngày");
    expect(parsed.approvedActions).toHaveLength(2);
    expect(parsed.approvedActions[1].level).toBe("nghiem_trong");
  });

  it("resolves URL context prefill priority (?q= > ?kpi= > ?dashboard=) and role chips", () => {
    expect(
      resolveInitialChatQuery({
        qParam: "  Doanh thu Q4  ",
        kpiParam: "revenue_mtd",
        dashboardParam: "overview",
      })
    ).toBe("Doanh thu Q4");

    expect(
      resolveInitialChatQuery({
        kpiParam: "ar_overdue",
        kpiName: "Công nợ quá hạn",
      })
    ).toContain("Công nợ quá hạn (ar_overdue)");

    expect(
      resolveInitialChatQuery({
        dashboardParam: "overview",
      })
    ).toContain("overview");

    expect(buildQuickAskChips("quan_ly_kho", null)).toHaveLength(3);
    expect(buildQuickAskChips("ceo", ["Câu hỏi 1", "Câu hỏi 2"])).toEqual([
      "Câu hỏi 1",
      "Câu hỏi 2",
    ]);
  });

  it("extracts trend.related_kpis into parsed.relatedKpis with kpiKey, name, value, unit, level", () => {
    const parsed = parseChatAnswer({
      summary: "Dư nợ ngắn hạn hiện tại là 236,42 Tỷ ₫.",
      trend: {
        kpi_key: "du_no_ngan_han",
        series: [{ period: "2026-07", value: 236_420_000_000 }],
        related_kpis: [
          {
            kpi_key: "ty_le_su_dung_han_muc",
            ten: "Tỷ lệ sử dụng hạn mức",
            value: 91.82,
            unit: "%",
            level: "nghiem_trong",
          },
          {
            kpi_key: "han_muc_con_lai",
            ten: "Hạn mức còn lại",
            value: 15_800_000_000,
            unit: "VND",
            level: "canh_bao",
          },
          {
            kpi_key: "ltv_ratio",
            ten: "Tỷ lệ LTV",
            value: 68.5,
            unit: "%",
            level: "binh_thuong",
          },
        ],
      },
    });

    expect(parsed.relatedKpis).toEqual([
      {
        kpiKey: "ty_le_su_dung_han_muc",
        name: "Tỷ lệ sử dụng hạn mức",
        value: 91.82,
        unit: "%",
        level: "nghiem_trong",
      },
      {
        kpiKey: "han_muc_con_lai",
        name: "Hạn mức còn lại",
        value: 15_800_000_000,
        unit: "VND",
        level: "canh_bao",
      },
      {
        kpiKey: "ltv_ratio",
        name: "Tỷ lệ LTV",
        value: 68.5,
        unit: "%",
        level: "binh_thuong",
      },
    ]);

    const emptyParsed = parseChatAnswer({ summary: "Không có dữ liệu tương quan." });
    expect(emptyParsed.relatedKpis).toEqual([]);

    expect(formatRelatedKpiValue(0.9182, "%")).toBe("91,8%");
    expect(formatRelatedKpiValue(0.045, "%")).toBe("4,5%");
    expect(formatRelatedKpiValue(91.82, "%")).toBe("91,8%");
    expect(formatRelatedKpiValue(15_800_000_000, "VND")).toBe("15,80 Tỷ ₫");
  });
});

describe("Admin helpers", () => {
  it("computes user status badges accurately for active, locked, and inactive accounts", () => {
    const now = new Date("2026-11-25T10:00:00Z");

    expect(
      getAdminUserStatus({ is_active: false, locked_until: null }, now)
    ).toEqual({ code: "inactive", label: "Vô hiệu", variant: "secondary" });

    expect(
      getAdminUserStatus(
        { is_active: true, locked_until: "2026-11-25T10:15:00Z" },
        now
      )
    ).toEqual({ code: "locked", label: "Bị khoá", variant: "warning" });

    expect(
      getAdminUserStatus(
        { is_active: true, locked_until: "2026-11-25T09:45:00Z" },
        now
      )
    ).toEqual({ code: "active", label: "Hoạt động", variant: "success" });
  });

  it("enforces self-protection guard so admin cannot disable or demote own account", () => {
    expect(canModifyTargetUser("u_admin", "u_admin")).toEqual({
      isSelf: true,
      canChangeRole: false,
      canChangeActive: false,
    });
    expect(canModifyTargetUser("u_admin", "u_ceo")).toEqual({
      isSelf: false,
      canChangeRole: true,
      canChangeActive: true,
    });
  });

  it("formats allowed profiles and filters active sessions", () => {
    expect(formatAllowedProfiles(["real", "synth"])).toBe("Thực tế, Mô phỏng");
    expect(formatAllowedProfiles([])).toBe("—");

    const now = new Date("2026-11-25T10:00:00Z");
    const sessions: AdminSessionItem[] = [
      {
        session_id: 1,
        user_id: "u_1",
        username: "ceo.minhlong",
        display_name: "Tổng Giám đốc",
        role: "ceo",
        created_at: "2026-11-25T08:00:00Z",
        expires_at: "2026-11-25T20:00:00Z",
        last_seen_at: "2026-11-25T09:50:00Z",
        client_ip: "10.0.0.5",
      },
      {
        session_id: 2,
        user_id: "u_2",
        username: "ktt.minhlong",
        display_name: "Kế toán trưởng",
        role: "ke_toan_truong",
        created_at: "2026-11-24T08:00:00Z",
        expires_at: "2026-11-25T09:00:00Z",
        last_seen_at: "2026-11-25T08:30:00Z",
        client_ip: "10.0.0.9",
      },
    ];

    expect(filterAdminSessions(sessions, { activeOnly: true }, now)).toHaveLength(1);
    expect(filterAdminSessions(sessions, { activeOnly: false, q: "ktt" }, now)).toHaveLength(1);
  });

  it("filters and formats auth audit events", () => {
    const events: AuthEventItem[] = [
      {
        id: 1,
        event_type: "login_failed",
        user_id: "u_ceo",
        username_attempted: "ceo.minhlong",
        actor_user_id: null,
        detail: { reason: "wrong_password" },
        client_ip: "192.168.1.10",
        created_at: "2026-11-25T09:00:00Z",
      },
      {
        id: 2,
        event_type: "user_created",
        user_id: "u_new",
        username_attempted: null,
        actor_user_id: "u_admin",
        detail: { role: "quan_ly_kho" },
        client_ip: "192.168.1.2",
        created_at: "2026-11-25T09:10:00Z",
      },
    ];

    expect(formatAuthEventDetail(events[0].detail)).toBe('{"reason":"wrong_password"}');
    expect(formatAuthEventDetail(null)).toBe("—");
    expect(filterAuthEvents(events, { eventType: "login_failed" })).toHaveLength(1);
    expect(filterAuthEvents(events, { q: "quan_ly_kho" })).toHaveLength(1);
  });
});
