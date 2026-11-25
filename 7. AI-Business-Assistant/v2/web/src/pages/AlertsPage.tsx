import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Plus,
  RefreshCw,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/context/AuthContext";
import { apiClient, ApiClientError } from "@/lib/api";
import type { AlertItem } from "@/lib/types";
import { cn, formatViDateTime } from "@/lib/utils";
import {
  extractAlertEvidence,
  filterAlerts,
  formatKpiValue,
  isCriticalSeverity,
  toActionLevel,
  type AlertSeverityFilter,
  type AlertStatusFilter,
} from "@/pages/businessHelpers";

export { extractAlertEvidence, filterAlerts } from "@/pages/businessHelpers";

export function AlertsPage() {
  const { activeProfile } = useAuth();

  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [severityFilter, setSeverityFilter] = useState<AlertSeverityFilter>("all");
  const [statusFilter, setStatusFilter] = useState<AlertStatusFilter>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ackBusy, setAckBusy] = useState(false);

  // Create action dialog state
  const [actionDialogOpen, setActionDialogOpen] = useState(false);
  const [actionTitle, setActionTitle] = useState("");
  const [actionDueDate, setActionDueDate] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiClient.listAlerts({ profile: activeProfile });
      setAlerts(res.alerts);
      setSelectedId((prev) => {
        if (prev !== null && res.alerts.some((a) => a.id === prev)) {
          return prev;
        }
        return res.alerts[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể tải danh sách cảnh báo."
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeProfile]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const filteredAlerts = useMemo(
    () => filterAlerts(alerts, { severity: severityFilter, status: statusFilter }),
    [alerts, severityFilter, statusFilter]
  );

  const selectedAlert = useMemo(() => {
    if (filteredAlerts.length === 0) return null;
    return (
      filteredAlerts.find((a) => a.id === selectedId) ?? filteredAlerts[0]
    );
  }, [filteredAlerts, selectedId]);

  const handleAck = async (alert: AlertItem) => {
    if (alert.is_acknowledged || ackBusy) return;
    setAckBusy(true);
    try {
      const res = await apiClient.ackAlert(alert.id, activeProfile);
      setAlerts((prev) =>
        prev.map((item) =>
          item.id === alert.id
            ? {
                ...item,
                is_acknowledged: res.is_acknowledged,
                acknowledged_at: res.acknowledged_at,
                acknowledged_by: res.acknowledged_by,
              }
            : item
        )
      );
    } catch {
      // Ignore transient error; user can retry
    } finally {
      setAckBusy(false);
    }
  };

  const openActionDialog = (alert: AlertItem) => {
    const ev = extractAlertEvidence(alert);
    setActionTitle(ev.approvedActions[0] ?? "");
    setActionDueDate("");
    setActionNote("");
    setActionError(null);
    setActionDialogOpen(true);
  };

  const handleCreateAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAlert || !actionTitle.trim()) return;
    setActionSubmitting(true);
    setActionError(null);
    try {
      await apiClient.createAction(
        {
          source_type: "alert",
          source_ref: String(selectedAlert.id),
          kpi_key: selectedAlert.kpi_key,
          level: toActionLevel(selectedAlert.severity || selectedAlert.alert_level),
          title: actionTitle.trim(),
          due_date: actionDueDate.trim() || null,
          note: actionNote.trim() || null,
        },
        activeProfile
      );
      setActionDialogOpen(false);
      setActionSuccess("Đã tạo kế hoạch hành động mới.");
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể tạo hành động."
      );
    } finally {
      setActionSubmitting(false);
    }
  };

  const evidence = selectedAlert ? extractAlertEvidence(selectedAlert) : null;

  return (
    <div className="space-y-4">
      {actionSuccess && (
        <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <span>{actionSuccess}</span>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="text-xs font-medium underline"
          >
            Đóng
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Master list + Filters */}
        <Card className="flex flex-col lg:col-span-5">
          <CardHeader className="space-y-3 border-b border-border pb-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Danh sách cảnh báo</CardTitle>
                <CardDescription>
                  Hiển thị {filteredAlerts.length} / {alerts.length} cảnh báo
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAlerts()}
                className="gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Tải lại
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Select
                aria-label="Lọc theo mức độ"
                value={severityFilter}
                onChange={(e) =>
                  setSeverityFilter(e.target.value as AlertSeverityFilter)
                }
              >
                <option value="all">Tất cả mức độ</option>
                <option value="critical">Nguy cấp</option>
                <option value="warning">Cảnh báo</option>
              </Select>

              <Select
                aria-label="Lọc theo trạng thái"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as AlertStatusFilter)
                }
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="unacked">Chưa xem</option>
                <option value="acked">Đã xem</option>
              </Select>
            </div>
          </CardHeader>

          <CardContent className="flex-1 space-y-2 p-3">
            {isLoading ? (
              <div className="space-y-2">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-md border border-border bg-muted/40"
                  />
                ))}
              </div>
            ) : error ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                {error}
              </div>
            ) : filteredAlerts.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                Không có cảnh báo phù hợp với bộ lọc.
              </div>
            ) : (
              filteredAlerts.map((item) => {
                const isSelected = selectedAlert?.id === item.id;
                const critical = isCriticalSeverity(
                  item.severity || item.alert_level
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      "w-full rounded-md border p-3 text-left transition-colors",
                      isSelected
                        ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                        : "border-border bg-card hover:bg-muted/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant={critical ? "destructive" : "warning"}>
                          {critical ? "Nguy cấp" : "Cảnh báo"}
                        </Badge>
                        {item.is_acknowledged ? (
                          <Badge variant="success">Đã xem</Badge>
                        ) : (
                          <Badge variant="outline">Chưa xem</Badge>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {item.kpi_key}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm font-medium text-foreground">
                      {item.message}
                    </p>
                    <div className="mt-1.5 text-[11px] text-muted-foreground">
                      {formatViDateTime(item.created_at)}
                      {item.occurrence_count > 1 &&
                        ` · Lặp ${item.occurrence_count} lần`}
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Right: Detail View */}
        <Card className="lg:col-span-7">
          {!selectedAlert || !evidence ? (
            <CardContent className="flex h-full min-h-[360px] items-center justify-center text-sm text-muted-foreground">
              Chọn một cảnh báo bên trái để xem chi tiết và chuỗi bằng chứng.
            </CardContent>
          ) : (
            <>
              <CardHeader className="border-b border-border pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          isCriticalSeverity(
                            selectedAlert.severity || selectedAlert.alert_level
                          )
                            ? "destructive"
                            : "warning"
                        }
                      >
                        {isCriticalSeverity(
                          selectedAlert.severity || selectedAlert.alert_level
                        )
                          ? "Nguy cấp"
                          : "Cảnh báo"}
                      </Badge>
                      <span className="font-mono text-xs font-medium text-muted-foreground">
                        {selectedAlert.kpi_key}
                      </span>
                      {selectedAlert.domain && (
                        <Badge variant="outline">{selectedAlert.domain}</Badge>
                      )}
                    </div>
                    <CardTitle className="text-lg leading-snug">
                      {selectedAlert.message}
                    </CardTitle>
                    <CardDescription>
                      Phát hiện lúc {formatViDateTime(selectedAlert.created_at)}
                      {selectedAlert.is_acknowledged &&
                        selectedAlert.acknowledged_at && (
                          <>
                            {" · "}Đã xem lúc{" "}
                            {formatViDateTime(selectedAlert.acknowledged_at)}
                          </>
                        )}
                    </CardDescription>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={
                        selectedAlert.is_acknowledged ? "secondary" : "outline"
                      }
                      size="sm"
                      disabled={selectedAlert.is_acknowledged || ackBusy}
                      onClick={() => void handleAck(selectedAlert)}
                      className="gap-1.5"
                    >
                      {selectedAlert.is_acknowledged ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          Đã xem
                        </>
                      ) : (
                        <>
                          <Check className="h-4 w-4" />
                          ✓ Đã xem
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openActionDialog(selectedAlert)}
                      className="gap-1.5"
                    >
                      <Plus className="h-4 w-4" />
                      Tạo hành động
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-5 pt-5">
                {/* 3 Metric Cards */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-md border border-border bg-slate-50 p-3.5">
                    <div className="text-xs font-medium text-muted-foreground">
                      Giá trị thực tế
                    </div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums text-primary">
                      {formatKpiValue(evidence.actualValue, evidence.unit)}
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-slate-50 p-3.5">
                    <div className="text-xs font-medium text-muted-foreground">
                      Ngưỡng cảnh báo
                    </div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums text-secondary">
                      {formatKpiValue(evidence.thresholdValue, evidence.unit)}
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-slate-50 p-3.5">
                    <div className="text-xs font-medium text-muted-foreground">
                      Kỳ dữ liệu
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                      {evidence.periodLabel || "—"}
                    </div>
                  </div>
                </div>

                {/* Coverage Warning if present */}
                {evidence.coverageWarning && (
                  <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>{evidence.coverageWarning}</span>
                  </div>
                )}

                {/* Evidence Time-Series Chart */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-foreground">
                      Chuỗi dữ liệu bằng chứng
                    </h4>
                    {evidence.thresholdValue !== null && (
                      <span className="text-xs text-muted-foreground">
                        Đường nét đứt đỏ: Ngưỡng cảnh báo
                      </span>
                    )}
                  </div>
                  <KpiChart
                    data={evidence.series}
                    variant="line"
                    height={250}
                    unit={evidence.unit}
                    threshold={evidence.thresholdValue}
                  />
                </div>
              </CardContent>
            </>
          )}
        </Card>
      </div>

      {/* Create Action Dialog */}
      <Dialog open={actionDialogOpen} onOpenChange={setActionDialogOpen}>
        <DialogContent onClose={() => setActionDialogOpen(false)}>
          <form onSubmit={(e) => void handleCreateAction(e)}>
            <DialogHeader>
              <DialogTitle>Tạo kế hoạch hành động</DialogTitle>
              <DialogDescription>
                Gắn trực tiếp với cảnh báo{" "}
                <span className="font-mono font-medium">
                  {selectedAlert?.kpi_key}
                </span>
              </DialogDescription>
            </DialogHeader>

            <div className="mt-4 space-y-3">
              {evidence && evidence.approvedActions.length > 0 ? (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">
                    Hành động đề xuất đã phê duyệt *
                  </label>
                  <Select
                    required
                    value={actionTitle}
                    onChange={(e) => setActionTitle(e.target.value)}
                  >
                    {evidence.approvedActions.map((act) => (
                      <option key={act} value={act}>
                        {act}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                  Cảnh báo này chưa có hành động đề xuất được phê duyệt từ hệ thống.
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Hạn hoàn thành (tuỳ chọn)
                </label>
                <Input
                  type="date"
                  value={actionDueDate}
                  onChange={(e) => setActionDueDate(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Ghi chú chi tiết
                </label>
                <textarea
                  rows={3}
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Mô tả hướng xử lý..."
                />
              </div>

              {actionError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {actionError}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setActionDialogOpen(false)}
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                disabled={
                  actionSubmitting ||
                  !evidence ||
                  evidence.approvedActions.length === 0 ||
                  !actionTitle.trim()
                }
              >
                {actionSubmitting ? "Đang lưu..." : "Lưu hành động"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default AlertsPage;
