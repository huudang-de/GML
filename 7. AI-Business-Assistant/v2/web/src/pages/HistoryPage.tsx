import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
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
import { useAuth } from "@/context/AuthContext";
import { apiClient, ApiClientError } from "@/lib/api";
import type { HistoryTurnItem } from "@/lib/types";
import { formatViDateTime } from "@/lib/utils";
import { filterHistoryTurns } from "@/pages/businessHelpers";

export { filterHistoryTurns } from "@/pages/businessHelpers";

export function HistoryPage() {
  const { activeProfile } = useAuth();
  const navigate = useNavigate();

  const [turns, setTurns] = useState<HistoryTurnItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiClient.getHistory({ profile: activeProfile });
      setTurns(res.turns);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể tải lịch sử truy vấn."
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeProfile]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const filteredTurns = useMemo(
    () => filterHistoryTurns(turns, searchQuery),
    [turns, searchQuery]
  );

  const handleClearHistory = async () => {
    setClearing(true);
    setClearError(null);
    try {
      await apiClient.clearHistory({ profile: activeProfile });
      setTurns([]);
      setConfirmClearOpen(false);
    } catch (err) {
      setClearError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể xoá lịch sử truy vấn."
      );
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Lịch sử Truy vấn AI</CardTitle>
            <CardDescription>
              Tìm kiếm và mở lại các câu hỏi phân tích đã thực hiện.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo câu hỏi, tóm tắt..."
                className="pl-8"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadHistory()}
              className="gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Làm mới
            </Button>

            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={turns.length === 0}
              onClick={() => {
                setClearError(null);
                setConfirmClearOpen(true);
              }}
              className="gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Xoá lịch sử
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-4">
          {isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Đang tải lịch sử truy vấn...
            </div>
          ) : error ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {error}
            </div>
          ) : filteredTurns.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {turns.length === 0
                ? "Chưa có lịch sử truy vấn nào."
                : "Không tìm thấy câu hỏi nào khớp với từ khoá."}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTurns.map((turn) => (
                <div
                  key={`${turn.session_id}-${turn.turn_id}`}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center"
                >
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/chat?q=${encodeURIComponent(turn.query)}`)
                    }
                    className="min-w-0 flex-1 space-y-1.5 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {turn.query}
                      </span>
                      {turn.intent && (
                        <Badge variant="outline" className="text-[10px]">
                          {turn.intent}
                        </Badge>
                      )}
                    </div>
                    {turn.answer_summary && (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {turn.answer_summary}
                      </p>
                    )}
                    <div className="text-[11px] text-muted-foreground">
                      {formatViDateTime(turn.created_at)}
                    </div>
                  </button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      navigate(`/chat?q=${encodeURIComponent(turn.query)}`)
                    }
                    className="shrink-0 gap-1.5"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-primary" />
                    Hỏi lại trong Chat
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Clear History Confirmation Dialog */}
      <Dialog
        open={confirmClearOpen}
        onOpenChange={(open) => {
          setConfirmClearOpen(open);
          if (!open) setClearError(null);
        }}
      >
        <DialogContent
          onClose={() => {
            setConfirmClearOpen(false);
            setClearError(null);
          }}
        >
          <DialogHeader>
            <DialogTitle>Xác nhận xoá lịch sử truy vấn</DialogTitle>
            <DialogDescription>
              Toàn bộ lịch sử hội thoại trên nguồn dữ liệu{" "}
              <span className="font-semibold text-foreground">
                {activeProfile}
              </span>{" "}
              sẽ bị xoá vĩnh viễn và không thể khôi phục.
            </DialogDescription>
          </DialogHeader>

          {clearError && (
            <div className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {clearError}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmClearOpen(false)}
            >
              Huỷ
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={clearing}
              onClick={() => void handleClearHistory()}
            >
              {clearing ? "Đang xoá..." : "Xoá toàn bộ lịch sử"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default HistoryPage;
