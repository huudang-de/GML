import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, RefreshCw } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/context/AuthContext";
import { apiClient, ApiClientError } from "@/lib/api";
import type { ActionItem, ActionLevel, ActionStatus } from "@/lib/types";
import { formatViDateTime } from "@/lib/utils";
import {
  filterActions,
  getActionStatusMeta,
  type ActionStatusFilter,
} from "@/pages/businessHelpers";

export { filterActions, getActionStatusMeta } from "@/pages/businessHelpers";

export function ActionsPage() {
  const { activeProfile } = useAuth();

  const [actions, setActions] = useState<ActionItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<ActionStatusFilter>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createKpiKey, setCreateKpiKey] = useState("");
  const [createLevel, setCreateLevel] = useState<ActionLevel>("canh_bao");
  const [createDueDate, setCreateDueDate] = useState("");
  const [createNote, setCreateNote] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Update Dialog
  const [editingAction, setEditingAction] = useState<ActionItem | null>(null);
  const [editStatus, setEditStatus] = useState<ActionStatus>("open");
  const [editNote, setEditNote] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const loadActions = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiClient.listActions({ profile: activeProfile });
      setActions(res.actions);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể tải danh sách kế hoạch hành động."
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeProfile]);

  useEffect(() => {
    void loadActions();
  }, [loadActions]);

  const filteredActions = useMemo(
    () => filterActions(actions, statusFilter),
    [actions, statusFilter]
  );

  const openCreateModal = () => {
    setCreateTitle("");
    setCreateKpiKey("");
    setCreateLevel("canh_bao");
    setCreateDueDate("");
    setCreateNote("");
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTitle.trim() || !createKpiKey.trim()) return;
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await apiClient.createAction(
        {
          source_type: "chat",
          source_ref: `manual-${Date.now()}`,
          kpi_key: createKpiKey.trim(),
          level: createLevel,
          title: createTitle.trim(),
          due_date: createDueDate.trim() || null,
          note: createNote.trim() || null,
        },
        activeProfile
      );
      setActions((prev) => [created, ...prev]);
      setCreateOpen(false);
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể tạo hành động."
      );
    } finally {
      setCreateBusy(false);
    }
  };

  const openEditModal = (action: ActionItem) => {
    setEditingAction(action);
    setEditStatus((action.status as ActionStatus) || "open");
    setEditNote(action.note ?? "");
    setEditError(null);
  };

  const handleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAction) return;
    setEditBusy(true);
    setEditError(null);
    try {
      const updated = await apiClient.updateAction(
        editingAction.id,
        {
          status: editStatus,
          note: editNote.trim() || null,
        },
        activeProfile
      );
      setActions((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setEditingAction(null);
    } catch (err) {
      setEditError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể cập nhật hành động."
      );
    } finally {
      setEditBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Danh sách Kế hoạch Hành động</CardTitle>
            <CardDescription>
              Theo dõi và cập nhật tiến độ xử lý các đầu việc từ cảnh báo & AI.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Lọc theo trạng thái"
              className="w-44"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as ActionStatusFilter)
              }
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="open">Chờ xử lý</option>
              <option value="in_progress">Đang thực hiện</option>
              <option value="done">Hoàn thành</option>
              <option value="dismissed">Đã huỷ</option>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadActions()}
              className="gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Làm mới
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={openCreateModal}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Thêm hành động
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Đang tải danh sách hành động...
            </div>
          ) : error ? (
            <div className="m-4 rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {error}
            </div>
          ) : filteredActions.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Không có hành động nào khớp với bộ lọc hiện tại.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Đầu việc</TableHead>
                  <TableHead>KPI</TableHead>
                  <TableHead>Mức độ</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Hạn xử lý</TableHead>
                  <TableHead>Cập nhật</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredActions.map((act) => {
                  const statusMeta = getActionStatusMeta(act.status);
                  const isCritical = act.level === "nghiem_trong";
                  return (
                    <TableRow key={act.id}>
                      <TableCell className="max-w-xs">
                        <div className="font-medium text-foreground">
                          {act.title}
                        </div>
                        {act.note && (
                          <div className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                            {act.note}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {act.kpi_key}
                      </TableCell>
                      <TableCell>
                        <Badge variant={isCritical ? "destructive" : "warning"}>
                          {isCritical ? "Nghiêm trọng" : "Cảnh báo"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusMeta.variant}>
                          {statusMeta.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {act.due_date || "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatViDateTime(act.updated_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(act)}
                          className="gap-1.5"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Cập nhật
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create Action Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent onClose={() => setCreateOpen(false)}>
          <form onSubmit={(e) => void handleCreateSubmit(e)}>
            <DialogHeader>
              <DialogTitle>Thêm kế hoạch hành động</DialogTitle>
              <DialogDescription>
                Tạo đầu việc mới để theo dõi xử lý KPI hoặc cảnh báo.
              </DialogDescription>
            </DialogHeader>

            <div className="mt-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Tiêu đề hành động *
                </label>
                <Input
                  required
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  placeholder="Ví dụ: Kiểm tra công nợ quá hạn..."
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">
                    Mã KPI *
                  </label>
                  <Input
                    required
                    value={createKpiKey}
                    onChange={(e) => setCreateKpiKey(e.target.value)}
                    placeholder="revenue_mtd"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">
                    Mức độ
                  </label>
                  <Select
                    value={createLevel}
                    onChange={(e) =>
                      setCreateLevel(e.target.value as ActionLevel)
                    }
                  >
                    <option value="canh_bao">Cảnh báo</option>
                    <option value="nghiem_trong">Nghiêm trọng</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Hạn hoàn thành
                </label>
                <Input
                  type="date"
                  value={createDueDate}
                  onChange={(e) => setCreateDueDate(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Ghi chú
                </label>
                <textarea
                  rows={3}
                  value={createNote}
                  onChange={(e) => setCreateNote(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Ghi chú thực hiện..."
                />
              </div>

              {createError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {createError}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Huỷ
              </Button>
              <Button type="submit" disabled={createBusy}>
                {createBusy ? "Đang tạo..." : "Tạo hành động"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Update Action Dialog */}
      <Dialog
        open={Boolean(editingAction)}
        onOpenChange={(open) => {
          if (!open) setEditingAction(null);
        }}
      >
        <DialogContent onClose={() => setEditingAction(null)}>
          <form onSubmit={(e) => void handleUpdateSubmit(e)}>
            <DialogHeader>
              <DialogTitle>Cập nhật hành động</DialogTitle>
              <DialogDescription>{editingAction?.title}</DialogDescription>
            </DialogHeader>

            <div className="mt-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Trạng thái
                </label>
                <Select
                  value={editStatus}
                  onChange={(e) =>
                    setEditStatus(e.target.value as ActionStatus)
                  }
                >
                  <option value="open">Chờ xử lý</option>
                  <option value="in_progress">Đang thực hiện</option>
                  <option value="done">Hoàn thành</option>
                  <option value="dismissed">Đã huỷ</option>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Ghi chú cập nhật
                </label>
                <textarea
                  rows={3}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Nhập kết quả hoặc tiến độ mới..."
                />
              </div>

              {editError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {editError}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingAction(null)}
              >
                Huỷ
              </Button>
              <Button type="submit" disabled={editBusy}>
                {editBusy ? "Đang lưu..." : "Lưu thay đổi"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default ActionsPage;
