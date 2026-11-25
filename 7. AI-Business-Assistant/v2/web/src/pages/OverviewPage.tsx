import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  CheckSquare,
  MessageSquare,
  Pin,
  PinOff,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { KpiChart } from "@/components/layout/KpiChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/context/AuthContext";
import { apiClient, ApiClientError } from "@/lib/api";
import type { ActionItem, OverviewKpiCard, OverviewResponse } from "@/lib/types";
import { cn, formatPct, formatViDateTime } from "@/lib/utils";
import {
  computeOverviewHealth,
  formatKpiValue,
  getActionStatusMeta,
  isCriticalSeverity,
} from "@/pages/businessHelpers";

export { computeOverviewHealth, formatKpiValue } from "@/pages/businessHelpers";

export function OverviewPage() {
  const { activeProfile } = useAuth();
  const navigate = useNavigate();

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [recentActions, setRecentActions] = useState<ActionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pinBusyKeys, setPinBusyKeys] = useState<Record<string, boolean>>({});

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [ovRes, actRes] = await Promise.allSettled([
        apiClient.getOverview(activeProfile),
        apiClient.listActions({ profile: activeProfile }),
      ]);

      if (ovRes.status === "fulfilled") {
        setOverview(ovRes.value);
      } else {
        const err = ovRes.reason;
        setError(
          err instanceof ApiClientError
            ? err.detailMessage
            : "Không thể tải dữ liệu tổng quan."
        );
      }

      if (actRes.status === "fulfilled") {
        setRecentActions(actRes.value.actions.slice(0, 5));
      } else {
        setRecentActions([]);
      }
    } finally {
      setIsLoading(false);
    }
  }, [activeProfile]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTogglePin = async (kpi: OverviewKpiCard) => {
    const key = kpi.kpi_key;
    if (pinBusyKeys[key]) return;
    setPinBusyKeys((prev) => ({ ...prev, [key]: true }));
    try {
      if (kpi.pinned) {
        await apiClient.removePin(key, activeProfile);
      } else {
        await apiClient.addPin(key, activeProfile);
      }
      setOverview((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          kpis: prev.kpis.map((item) =>
            item.kpi_key === key ? { ...item, pinned: !kpi.pinned } : item
          ),
        };
      });
    } catch {
      // Keep current pin state if API fails
    } finally {
      setPinBusyKeys((prev) => ({ ...prev, [key]: false }));
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-lg border border-border bg-card"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-52 animate-pulse rounded-lg border border-border bg-card"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Không thể tải Tổng quan Điều hành</CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" onClick={() => void loadData()} className="gap-2">
            <RefreshCw className="h-4 w-4" />
            Thử lại
          </Button>
        </CardContent>
      </Card>
    );
  }

  const kpis = overview?.kpis ?? [];
  const health = computeOverviewHealth(kpis, overview?.open_alerts);
  const topAlerts = overview?.top_alerts ?? [];

  return (
    <div className="space-y-6">
      {/* Top Health Summary Ribbon & Morning Briefing */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-primary">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Điểm báo sáng AI</span>
                </div>
                <CardTitle className="text-lg">
                  {overview?.greeting_title || "Tổng quan điều hành doanh nghiệp"}
                </CardTitle>
                <CardDescription>
                  Cập nhật dữ liệu:{" "}
                  <span className="font-medium text-foreground">
                    {overview?.as_of_date || "—"}
                  </span>
                  {overview?.last_alert_job_at && (
                    <>
                      {" · "}Quét cảnh báo:{" "}
                      <span className="font-medium text-foreground">
                        {formatViDateTime(overview.last_alert_job_at)}
                      </span>
                    </>
                  )}
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadData()}
                className="shrink-0 gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Làm mới
              </Button>
            </div>
          </CardHeader>
          {overview?.suggested_questions && overview.suggested_questions.length > 0 && (
            <CardContent className="pt-0">
              <div className="flex flex-wrap gap-2">
                {overview.suggested_questions.slice(0, 3).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => navigate(`/chat?q=${encodeURIComponent(q)}`)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-slate-50 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                  >
                    <MessageSquare className="h-3 w-3 text-primary" />
                    <span className="truncate max-w-[260px]">{q}</span>
                  </button>
                ))}
              </div>
            </CardContent>
          )}
        </Card>

        <div className="grid grid-cols-3 gap-3 lg:col-span-5">
          <Card className="border-emerald-200 bg-emerald-50/60">
            <CardContent className="flex h-full flex-col justify-between p-4">
              <div className="flex items-center justify-between text-emerald-700">
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Đạt
                </span>
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-800">
                {health.ok}
              </div>
              <div className="text-xs text-emerald-700/80">KPI ổn định</div>
            </CardContent>
          </Card>

          <Card className="border-amber-200 bg-amber-50/60">
            <CardContent className="flex h-full flex-col justify-between p-4">
              <div className="flex items-center justify-between text-amber-800">
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Cảnh báo
                </span>
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-900">
                {health.warning}
              </div>
              <div className="text-xs text-amber-800/80">Cần theo dõi</div>
            </CardContent>
          </Card>

          <Card className="border-rose-200 bg-rose-50/60">
            <CardContent className="flex h-full flex-col justify-between p-4">
              <div className="flex items-center justify-between text-rose-700">
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Nguy cấp
                </span>
                <AlertOctagon className="h-4 w-4" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-800">
                {health.critical}
              </div>
              <div className="text-xs text-rose-700/80">Xử lý ngay</div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Bento KPI Grid (3 columns on desktop) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Chỉ số KPI trọng tâm ({kpis.length})
          </h2>
        </div>

        {kpis.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Chưa có dữ liệu KPI cho vai trò hiện tại.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {kpis.map((kpi) => {
              const hasDelta =
                typeof kpi.delta_pct === "number" && Number.isFinite(kpi.delta_pct);
              const isPositive = (kpi.delta_pct ?? 0) >= 0;
              const isPinBusy = Boolean(pinBusyKeys[kpi.kpi_key]);

              return (
                <Card
                  key={kpi.kpi_key}
                  className={cn(
                    "flex flex-col justify-between transition-shadow hover:shadow-md",
                    kpi.pinned && "border-primary/40 ring-1 ring-primary/10"
                  )}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <CardTitle className="truncate text-sm font-semibold">
                          {kpi.kpi_name || kpi.kpi_key}
                        </CardTitle>
                        <div className="mt-1 flex items-center gap-1.5">
                          <Badge variant="outline" className="text-[10px]">
                            {kpi.domain}
                          </Badge>
                          {kpi.pinned && (
                            <Badge variant="default" className="text-[10px]">
                              Đã ghim
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant={kpi.pinned ? "secondary" : "ghost"}
                          size="icon"
                          className="h-8 w-8"
                          disabled={isPinBusy}
                          onClick={() => void handleTogglePin(kpi)}
                          title={kpi.pinned ? "Bỏ ghim KPI" : "Ghim KPI"}
                          aria-label={kpi.pinned ? "Bỏ ghim KPI" : "Ghim KPI"}
                        >
                          {kpi.pinned ? (
                            <PinOff className="h-3.5 w-3.5 text-primary" />
                          ) : (
                            <Pin className="h-3.5 w-3.5 text-muted-foreground" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() =>
                            navigate(`/chat?kpi=${encodeURIComponent(kpi.kpi_key)}`)
                          }
                          title="Hỏi AI về KPI này"
                          aria-label="Hỏi AI về KPI này"
                        >
                          <MessageSquare className="h-3.5 w-3.5 text-secondary" />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3 pt-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="font-mono text-2xl font-bold tabular-nums text-secondary">
                        {formatKpiValue(kpi.value, kpi.unit)}
                      </div>
                      {hasDelta ? (
                        <Badge
                          variant={isPositive ? "success" : "destructive"}
                          className="gap-1 font-mono tabular-nums"
                        >
                          {isPositive ? (
                            <TrendingUp className="h-3 w-3" />
                          ) : (
                            <TrendingDown className="h-3 w-3" />
                          )}
                          {isPositive ? "+" : ""}
                          {formatPct(kpi.delta_pct)}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>

                    {kpi.error ? (
                      <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700">
                        {kpi.error}
                      </div>
                    ) : (
                      <KpiChart
                        data={kpi.series}
                        variant="bar"
                        compact
                        unit={kpi.unit}
                      />
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom Split: Urgent Alerts & Recent Actions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-primary" />
              <CardTitle className="text-base">Cảnh báo nóng</CardTitle>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1 text-xs"
              onClick={() => navigate("/alerts")}
            >
              Xem tất cả
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {topAlerts.length === 0 ? (
              <div className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
                Không có cảnh báo nóng nào đang mở.
              </div>
            ) : (
              topAlerts.slice(0, 5).map((alert) => {
                const critical = isCriticalSeverity(
                  alert.severity || alert.alert_level
                );
                return (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => navigate("/alerts")}
                    className="flex w-full items-start justify-between gap-3 rounded-md border border-border p-3 text-left transition-colors hover:bg-muted/50"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge variant={critical ? "destructive" : "warning"}>
                          {critical ? "Nguy cấp" : "Cảnh báo"}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          {alert.kpi_key}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-sm font-medium text-foreground">
                        {alert.message}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatViDateTime(alert.created_at)}
                    </span>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-secondary" />
              <CardTitle className="text-base">Kế hoạch hành động gần nhất</CardTitle>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1 text-xs"
              onClick={() => navigate("/actions")}
            >
              Xem tất cả
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {recentActions.length === 0 ? (
              <div className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
                Chưa có kế hoạch hành động nào.
              </div>
            ) : (
              recentActions.map((act) => {
                const meta = getActionStatusMeta(act.status);
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => navigate("/actions")}
                    className="flex w-full items-start justify-between gap-3 rounded-md border border-border p-3 text-left transition-colors hover:bg-muted/50"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {act.title}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono">{act.kpi_key}</span>
                        {act.due_date && <span>· Hạn: {act.due_date}</span>}
                      </div>
                    </div>
                    <Badge variant={meta.variant} className="shrink-0">
                      {meta.label}
                    </Badge>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default OverviewPage;
