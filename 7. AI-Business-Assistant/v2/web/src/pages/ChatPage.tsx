import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Info,
  Loader2,
  Pin,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  User,
} from "lucide-react";
import { KpiChart } from "@/components/layout/KpiChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import type {
  ActionLevel,
  KpiValueResponse,
  RelatedKpiLevel,
  ResponseMode,
} from "@/lib/types";
import { cn, formatPct, formatViDateTime, ROLE_LABELS_VI } from "@/lib/utils";
import { formatKpiValue } from "@/pages/businessHelpers";
import {
  buildCsvContent,
  buildQuickAskChips,
  formatRelatedKpiValue,
  parseChatAnswer,
  resolveInitialChatQuery,
  type ChatApprovedAction,
  type ParsedChatAnswer,
} from "@/pages/chatAndAdminHelpers";

export {
  buildCsvContent,
  buildQuickAskChips,
  formatRelatedKpiValue,
  parseChatAnswer,
  resolveInitialChatQuery,
} from "@/pages/chatAndAdminHelpers";

interface ChatTurnMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  requestId?: string;
  sessionId?: string;
  parsed?: ParsedChatAnswer;
  warnings?: string[];
  error?: string;
}

function renderFormattedText(text: string): React.ReactNode {
  if (!text) return null;
  const paragraphs = text.split(/\n{2,}/);
  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-foreground">
      {paragraphs.map((para, pIdx) => {
        const lines = para.split("\n");
        const isList = lines.every(
          (l) => l.trim().startsWith("- ") || l.trim().startsWith("• ") || l.trim() === ""
        );
        if (isList) {
          return (
            <ul key={pIdx} className="list-disc space-y-1 pl-5">
              {lines
                .map((l) => l.trim().replace(/^[-•]\s+/, ""))
                .filter(Boolean)
                .map((item, iIdx) => (
                  <li key={iIdx}>{renderInlineFormatting(item)}</li>
                ))}
            </ul>
          );
        }
        return (
          <p key={pIdx} className="whitespace-pre-line">
            {renderInlineFormatting(para)}
          </p>
        );
      })}
    </div>
  );
}

function renderInlineFormatting(line: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const RELATED_KPI_LEVEL_META: Record<
  RelatedKpiLevel,
  { label: string; variant: "destructive" | "warning" | "success" }
> = {
  nghiem_trong: { label: "Nghiêm trọng", variant: "destructive" },
  canh_bao: { label: "Cảnh báo", variant: "warning" },
  binh_thuong: { label: "Bình thường", variant: "success" },
};

const RESPONSE_MODE_META: Record<
  ResponseMode,
  { label: string; variant: "destructive" | "warning" | "secondary" | "outline" }
> = {
  alert_triage: { label: "Cảnh báo & Triage", variant: "destructive" },
  scalar_fact: { label: "Số liệu nhanh", variant: "outline" },
  ranking_table: { label: "Bảng xếp hạng", variant: "outline" },
  kpi_deep_dive: { label: "Phân tích sâu", variant: "outline" },
  abstention: { label: "Phạm vi hỗ trợ", variant: "secondary" },
};

function formatTableCellValue(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "number") {
    return Number.isFinite(val)
      ? new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(val)
      : "—";
  }
  if (typeof val === "boolean") return val ? "Có" : "Không";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function downloadCsvRows(rows: Array<Record<string, unknown>>, turnId: string) {
  const csv = buildCsvContent(rows);
  if (!csv) return;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bao-cao-${turnId}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function renderFiguresGrid(figures: ParsedChatAnswer["figures"]) {
  if (figures.length === 0) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {figures.map((fig, idx) => (
        <div
          key={`${fig.key ?? fig.name}-${idx}`}
          className="rounded-md border border-border bg-slate-50/70 p-3"
        >
          <div className="text-xs font-medium text-muted-foreground">{fig.name}</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
            {formatKpiValue(fig.value, fig.unit)}
          </div>
          {fig.asOf && (
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              Chốt: {formatViDateTime(fig.asOf)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function renderDataTable(
  tableRows: Array<Record<string, unknown>>,
  tableColumns: string[],
  maxRows: number
) {
  if (tableRows.length === 0 || tableColumns.length === 0) return null;
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            {tableColumns.map((col) => (
              <TableHead key={col}>{col}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {tableRows.slice(0, maxRows).map((row, rIdx) => (
            <TableRow key={rIdx}>
              {tableColumns.map((col) => (
                <TableCell
                  key={col}
                  className={cn(
                    typeof row[col] === "number" && "font-mono tabular-nums"
                  )}
                >
                  {formatTableCellValue(row[col])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function renderTrendAndRelatedBlock(
  parsed: ParsedChatAnswer,
  isSending: boolean,
  sendQuery: (q: string) => Promise<void>
) {
  const hasAny =
    parsed.series.length > 0 ||
    parsed.relatedKpis.length > 0 ||
    parsed.anomalies.length > 0;
  if (!hasAny) return null;

  return (
    <div className="space-y-3">
      {parsed.series.length > 0 && (
        <div className="space-y-2 rounded-md border border-border bg-slate-50/40 p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Xu hướng chuỗi thời gian
          </div>
          {parsed.trendSummary && (
            <p className="text-xs text-muted-foreground">{parsed.trendSummary}</p>
          )}
          <KpiChart
            data={parsed.series}
            variant="line"
            height={240}
            unit={parsed.chartUnit}
          />
        </div>
      )}

      {parsed.relatedKpis.length > 0 && (
        <div className="space-y-2 rounded-md border border-border bg-slate-50/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Tương quan KPI cùng chủ đề
            </span>
            <span className="text-[11px] text-muted-foreground">
              Nhấn vào thẻ để hỏi sâu hơn
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {parsed.relatedKpis.map((item) => {
              const levelMeta = RELATED_KPI_LEVEL_META[item.level];
              return (
                <button
                  key={item.kpiKey}
                  type="button"
                  disabled={isSending}
                  onClick={() =>
                    void sendQuery(
                      `Phân tích chi tiết chỉ số ${item.name} (${item.kpiKey}), xu hướng gần đây và các cảnh báo liên quan.`
                    )
                  }
                  className="flex flex-col justify-between gap-1.5 rounded-md border border-border bg-card p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-xs font-medium text-muted-foreground">
                      {item.name}
                    </span>
                    <Badge
                      variant={levelMeta.variant}
                      className="shrink-0 px-1.5 py-0 text-[10px]"
                    >
                      {levelMeta.label}
                    </Badge>
                  </div>
                  <div className="font-mono text-base font-bold tabular-nums text-foreground">
                    {formatRelatedKpiValue(item.value, item.unit)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {parsed.anomalies.length > 0 && (
        <div className="space-y-2">
          {parsed.anomalies.map((anom, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                <strong>
                  {anom.period ? `[${anom.period}] ` : ""}
                  Bất thường
                  {anom.severity ? ` (${anom.severity.toUpperCase()})` : ""}:
                </strong>{" "}
                {anom.reason}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function renderAdviceBlock(
  parsed: ParsedChatAnswer,
  heading = "Gợi ý hành động điều hành"
) {
  if (parsed.adviceGroups.length === 0 && parsed.disclaimers.length === 0) {
    return null;
  }
  return (
    <div className="space-y-2">
      {parsed.adviceGroups.length > 0 && (
        <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {heading}
          </div>
          <div className="space-y-2">
            {parsed.adviceGroups.map((group, gIdx) => {
              const sevMeta =
                group.level === "nghiem_trong"
                  ? { label: "🔴 Nghiêm trọng", variant: "destructive" as const }
                  : { label: "🟡 Cảnh báo", variant: "warning" as const };
              return (
                <div key={`${group.kpiKey ?? "advice"}-${gIdx}`} className="space-y-1">
                  {group.kpiKey && (
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {group.kpiKey}
                      </span>
                      <Badge variant={sevMeta.variant} className="px-1.5 py-0 text-[10px]">
                        {sevMeta.label}
                      </Badge>
                    </div>
                  )}
                  <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
                    {group.actions.map((act, aIdx) => (
                      <li key={`${gIdx}-${aIdx}`}>{act}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {parsed.disclaimers.map((disc, idx) => (
        <div
          key={`disc-${idx}`}
          className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-muted-foreground"
        >
          {disc}
        </div>
      ))}
    </div>
  );
}

function renderDrawers(parsed: ParsedChatAnswer) {
  if (!parsed.explanation && !parsed.sql && parsed.citations.length === 0) {
    return null;
  }
  return (
    <div className="space-y-2">
      {parsed.explanation && (
        <CollapsibleDrawer
          title="Công thức & Ý nghĩa nghiệp vụ"
          icon={<BookOpen className="h-3.5 w-3.5" />}
        >
          <div className="space-y-1.5 text-xs text-foreground">
            {parsed.explanation.ten && (
              <div>
                <span className="font-semibold">Chỉ số: </span>
                {parsed.explanation.ten}
              </div>
            )}
            {parsed.explanation.cong_thuc && (
              <div>
                <span className="font-semibold">Công thức: </span>
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
                  {parsed.explanation.cong_thuc}
                </code>
              </div>
            )}
            {parsed.explanation.y_nghia && (
              <div>
                <span className="font-semibold">Ý nghĩa: </span>
                {parsed.explanation.y_nghia}
              </div>
            )}
            {parsed.explanation.narrative && (
              <div>
                <span className="font-semibold">Diễn giải: </span>
                {parsed.explanation.narrative}
              </div>
            )}
          </div>
        </CollapsibleDrawer>
      )}

      {parsed.sql && (
        <CollapsibleDrawer
          title="Xem truy vấn SQL"
          icon={<Code2 className="h-3.5 w-3.5" />}
        >
          <pre className="overflow-x-auto rounded-md bg-slate-950 p-3 font-mono text-xs text-slate-100">
            {parsed.sql}
          </pre>
        </CollapsibleDrawer>
      )}

      {parsed.citations.length > 0 && (
        <CollapsibleDrawer
          title={`Nguồn trích dẫn RAG (${parsed.citations.length})`}
          icon={<BookOpen className="h-3.5 w-3.5" />}
        >
          <div className="space-y-2.5">
            {parsed.citations.map((cit, idx) => (
              <div
                key={`${cit.citationId}-${idx}`}
                className="rounded border border-border bg-card p-2.5 text-xs"
              >
                <div className="font-semibold text-foreground">
                  [{cit.citationId}] {cit.source}
                  {cit.headingPath && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      — {cit.headingPath}
                    </span>
                  )}
                </div>
                {cit.snippet && (
                  <p className="mt-1 text-muted-foreground">{cit.snippet}</p>
                )}
              </div>
            ))}
          </div>
        </CollapsibleDrawer>
      )}
    </div>
  );
}

function renderAlertTriageTable(
  tableRows: Array<Record<string, unknown>>,
  isSending: boolean,
  sendQuery: (q: string) => Promise<void>
) {
  if (tableRows.length === 0) return null;
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Chỉ số</TableHead>
            <TableHead>Giá trị hiện tại</TableHead>
            <TableHead>Ngưỡng</TableHead>
            <TableHead>Mức độ</TableHead>
            <TableHead>Thẩm quyền</TableHead>
            <TableHead className="text-right">Hành động</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tableRows.map((row, idx) => {
            const kpiKey = typeof row.kpi_key === "string" ? row.kpi_key : "";
            const tenChiSo =
              typeof row.ten_chi_so === "string" && row.ten_chi_so
                ? row.ten_chi_so
                : kpiKey || `Chỉ số ${idx + 1}`;
            const donVi = typeof row.don_vi === "string" ? row.don_vi : "";
            const rawNum =
              typeof row.gia_tri === "number"
                ? row.gia_tri
                : typeof row.gia_tri === "string" && row.gia_tri.trim() !== ""
                  ? Number(row.gia_tri)
                  : NaN;
            const giaTriText = Number.isFinite(rawNum)
              ? formatRelatedKpiValue(rawNum, donVi)
              : formatTableCellValue(row.gia_tri);
            const nguongText = formatTableCellValue(row.nguong_vi_pham);
            const rawSev = String(row.muc_do ?? "").trim().toLowerCase();
            const isCritical = rawSev === "nghiem_trong" || rawSev === "critical";
            const thamQuyenRaw =
              typeof row.tham_quyen === "string" ? row.tham_quyen : "";
            const thamQuyenLabel =
              ROLE_LABELS_VI[thamQuyenRaw] ?? (thamQuyenRaw || "—");

            return (
              <TableRow key={`${kpiKey || tenChiSo}-${idx}`}>
                <TableCell>
                  <div className="font-medium text-foreground">{tenChiSo}</div>
                  {kpiKey && (
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {kpiKey}
                    </div>
                  )}
                </TableCell>
                <TableCell className="font-mono font-semibold tabular-nums">
                  {giaTriText}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {nguongText}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={isCritical ? "destructive" : "warning"}
                    className="whitespace-nowrap text-[11px]"
                  >
                    {isCritical ? "🔴 Nghiêm trọng" : "🟡 Cảnh báo"}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {thamQuyenLabel}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSending}
                    onClick={() =>
                      void sendQuery(
                        `Phân tích xu hướng và đề xuất xử lý chỉ số ${tenChiSo}${kpiKey ? ` (${kpiKey})` : ""}`
                      )
                    }
                    className="h-7 whitespace-nowrap px-2 text-xs"
                  >
                    🔍 Phân tích sâu
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function CollapsibleDrawer({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-border bg-muted/20">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
      >
        <span className="flex items-center gap-2">
          {icon}
          {title}
        </span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>
      {open && <div className="border-t border-border p-3">{children}</div>}
    </div>
  );
}

export function ChatPage() {
  const { user, activeProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const kpiParam = searchParams.get("kpi");
  const dashboardParam = searchParams.get("dashboard");
  const qParam = searchParams.get("q");

  const [messages, setMessages] = useState<ChatTurnMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);

  const [contextKpi, setContextKpi] = useState<KpiValueResponse | null>(null);
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([]);

  // Per-turn interaction states
  const [feedbackMap, setFeedbackMap] = useState<Record<string, "up" | "down">>({});
  const [downCommentOpen, setDownCommentOpen] = useState<Record<string, boolean>>({});
  const [downComments, setDownComments] = useState<Record<string, string>>({});
  const [feedbackBusy, setFeedbackBusy] = useState<Record<string, boolean>>({});
  const [pinnedMap, setPinnedMap] = useState<Record<string, boolean>>({});
  const [pinBusy, setPinBusy] = useState<Record<string, boolean>>({});
  const [scalarTrendOpen, setScalarTrendOpen] = useState<Record<string, boolean>>({});
  const [scalarAdviceOpen, setScalarAdviceOpen] = useState<Record<string, boolean>>({});

  // Create Action Dialog state
  const [actionDialogOpen, setActionDialogOpen] = useState(false);
  const [actionSourceRef, setActionSourceRef] = useState("");
  const [actionApprovedList, setActionApprovedList] = useState<ChatApprovedAction[]>([]);
  const [actionTitle, setActionTitle] = useState("");
  const [actionKpiKey, setActionKpiKey] = useState("");
  const [actionAvailableKpis, setActionAvailableKpis] = useState<string[]>([]);
  const [actionLevel, setActionLevel] = useState<ActionLevel>("canh_bao");
  const [actionDueDate, setActionDueDate] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const lastAutoQueryKeyRef = useRef<string | null>(null);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  // Load role-appropriate suggested questions from overview
  useEffect(() => {
    let active = true;
    apiClient
      .getOverview(activeProfile)
      .then((ov) => {
        if (active) {
          setSuggestedQuestions(ov.suggested_questions ?? []);
        }
      })
      .catch(() => {
        if (active) {
          setSuggestedQuestions([]);
        }
      });
    return () => {
      active = false;
    };
  }, [activeProfile]);

  // Load optional KPI header chip when ?kpi= is present
  useEffect(() => {
    if (!kpiParam) {
      setContextKpi(null);
      return;
    }
    let active = true;
    apiClient
      .getKpi(kpiParam, { profile: activeProfile, include: "series" })
      .then((res) => {
        if (active) setContextKpi(res);
      })
      .catch(() => {
        if (active) setContextKpi(null);
      });
    return () => {
      active = false;
    };
  }, [kpiParam, activeProfile]);

  const sendQuery = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!trimmed || isSending) return;

      const userMsgId = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();

      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: "user",
          content: trimmed,
          createdAt: nowIso,
        },
      ]);
      setInputValue("");
      setIsSending(true);

      try {
        const resp = await apiClient.chat({
          query: trimmed,
          session_id: sessionId,
          data_profile: activeProfile,
        });
        setSessionId(resp.session_id);
        const parsed = parseChatAnswer(resp.answer, {
          responseKpiKeys: resp.kpi_keys,
          intent: resp.intent,
          trace: resp.trace,
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `ast-${resp.request_id}`,
            role: "assistant",
            content: parsed.summary,
            createdAt: new Date().toISOString(),
            requestId: resp.request_id,
            sessionId: resp.session_id,
            parsed,
            warnings: resp.warnings ?? [],
          },
        ]);
      } catch (err) {
        const errorMsg =
          err instanceof ApiClientError
            ? err.detailMessage
            : "Không thể kết nối máy chủ Trợ lý AI. Vui lòng thử lại sau.";
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            content: "",
            createdAt: new Date().toISOString(),
            error: errorMsg,
          },
        ]);
      } finally {
        setIsSending(false);
      }
    },
    [activeProfile, isSending, sessionId]
  );

  // URL context prefill (?q=, ?kpi=, ?dashboard=)
  useEffect(() => {
    const queryKey = `${qParam ?? ""}|${kpiParam ?? ""}|${dashboardParam ?? ""}`;
    if (queryKey === "||" || lastAutoQueryKeyRef.current === queryKey) {
      return;
    }
    // If ?kpi= is present, wait briefly for contextKpi or fallback to kpiParam
    const initialQuery = resolveInitialChatQuery({
      qParam,
      kpiParam,
      dashboardParam,
      kpiName: contextKpi?.kpi_key === kpiParam ? contextKpi?.kpi_name : null,
    });
    if (initialQuery) {
      lastAutoQueryKeyRef.current = queryKey;
      setInputValue(initialQuery);
    }
  }, [qParam, kpiParam, dashboardParam, contextKpi]);

  const quickChips = useMemo(
    () => buildQuickAskChips(user?.role, suggestedQuestions),
    [user?.role, suggestedQuestions]
  );

  const handleNewChat = () => {
    setMessages([]);
    setSessionId(null);
    setInputValue("");
    setFeedbackMap({});
    setDownCommentOpen({});
    setDownComments({});
    setScalarTrendOpen({});
    setScalarAdviceOpen({});
    setActionFeedback(null);
    if (qParam || kpiParam || dashboardParam) {
      setSearchParams({});
    }
  };

  const handleFeedback = async (
    turn: ChatTurnMessage,
    rating: "up" | "down",
    comment?: string
  ) => {
    if (!turn.requestId || feedbackBusy[turn.id]) return;
    setFeedbackBusy((prev) => ({ ...prev, [turn.id]: true }));
    try {
      await apiClient.submitFeedback(
        {
          request_id: turn.requestId,
          rating,
          session_id: turn.sessionId ?? sessionId,
          comment: comment?.trim() || null,
        },
        activeProfile
      );
      setFeedbackMap((prev) => ({ ...prev, [turn.id]: rating }));
      if (rating === "down") {
        setDownCommentOpen((prev) => ({ ...prev, [turn.id]: false }));
      }
    } catch {
      // Non-blocking error; keep UI responsive
    } finally {
      setFeedbackBusy((prev) => ({ ...prev, [turn.id]: false }));
    }
  };

  const handlePinKpi = async (turnId: string, kpiKey: string) => {
    const mapKey = `${turnId}:${kpiKey}`;
    if (pinBusy[mapKey] || pinnedMap[mapKey]) return;
    setPinBusy((prev) => ({ ...prev, [mapKey]: true }));
    try {
      await apiClient.addPin(kpiKey, activeProfile);
      setPinnedMap((prev) => ({ ...prev, [mapKey]: true }));
    } catch {
      // Ignore duplicate or transient pin errors
    } finally {
      setPinBusy((prev) => ({ ...prev, [mapKey]: false }));
    }
  };

  const openActionModal = (turn: ChatTurnMessage) => {
    if (!turn.requestId || !turn.parsed) return;
    const approved = turn.parsed.approvedActions;
    const kpis = turn.parsed.kpiKeys;
    const firstAction = approved[0];
    setActionSourceRef(turn.requestId);
    setActionApprovedList(approved);
    setActionAvailableKpis(kpis);
    setActionTitle(firstAction?.title ?? "");
    setActionKpiKey(firstAction?.kpiKey ?? kpis[0] ?? kpiParam ?? "");
    setActionLevel(firstAction?.level ?? "canh_bao");
    setActionDueDate("");
    setActionNote("");
    setActionFeedback(null);
    setActionDialogOpen(true);
  };

  const handleCreateActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionSourceRef || !actionTitle.trim() || !actionKpiKey.trim()) return;
    setActionSubmitting(true);
    setActionFeedback(null);
    try {
      await apiClient.createAction(
        {
          source_type: "chat",
          source_ref: actionSourceRef,
          kpi_key: actionKpiKey.trim(),
          level: actionLevel,
          title: actionTitle.trim(),
          due_date: actionDueDate.trim() || null,
          note: actionNote.trim() || null,
        },
        activeProfile
      );
      setActionFeedback({
        type: "success",
        text: "Đã tạo hành động mới từ hội thoại và lưu vào Kế hoạch Hành động.",
      });
      setTimeout(() => setActionDialogOpen(false), 700);
    } catch (err) {
      setActionFeedback({
        type: "error",
        text:
          err instanceof ApiClientError
            ? err.detailMessage
            : "Không thể tạo hành động.",
      });
    } finally {
      setActionSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-8.5rem)] max-w-5xl flex-col gap-3">
      {/* Top Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Trợ lý Hỏi đáp Nghiệp vụ AI
            </h2>
            <p className="text-xs text-muted-foreground">
              Truy vấn số liệu điều hành, xu hướng và tài liệu nội bộ theo phân quyền
            </p>
          </div>
          {kpiParam && (
            <Badge variant="outline" className="ml-1 gap-1.5 px-2.5 py-1 text-xs">
              <span className="font-medium">Ngữ cảnh KPI:</span>
              <span>{contextKpi?.kpi_name ?? kpiParam}</span>
              {contextKpi && (
                <span className="font-mono font-semibold tabular-nums text-primary">
                  {formatKpiValue(contextKpi.value, contextKpi.unit)}
                </span>
              )}
              {typeof contextKpi?.delta_pct === "number" && (
                <span className="font-mono tabular-nums text-muted-foreground">
                  ({contextKpi.delta_pct > 0 ? "+" : ""}
                  {formatPct(contextKpi.delta_pct)})
                </span>
              )}
            </Badge>
          )}
          {dashboardParam && !kpiParam && (
            <Badge variant="outline" className="ml-1 text-xs">
              Ngữ cảnh: {dashboardParam}
            </Badge>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleNewChat}
          className="gap-1.5"
          disabled={messages.length === 0 && !sessionId}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Cuộc hội thoại mới
        </Button>
      </div>

      {/* Message Stream */}
      <div className="flex-1 space-y-4 overflow-y-auto rounded-lg border border-border bg-slate-50/60 p-4">
        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-10 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Bot className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              Sẵn sàng hỗ trợ phân tích điều hành
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Chọn nhanh một câu hỏi gợi ý bên dưới hoặc nhập câu hỏi của bạn để bắt đầu.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void sendQuery(chip)}
                  disabled={isSending}
                  className="rounded-full border border-border bg-card px-3.5 py-2 text-left text-xs font-medium text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/5"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((turn) => {
            if (turn.role === "user") {
              return (
                <div key={turn.id} className="flex justify-end gap-2.5">
                  <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-[#1E2A38] px-4 py-2.5 text-sm text-white shadow-sm">
                    <p className="whitespace-pre-wrap">{turn.content}</p>
                  </div>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1E2A38] text-white">
                    <User className="h-4 w-4" />
                  </div>
                </div>
              );
            }

            if (turn.error) {
              return (
                <div key={turn.id} className="flex items-start gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700">
                    <AlertTriangle className="h-4 w-4" />
                  </div>
                  <Card className="max-w-[88%] border-rose-200 bg-rose-50">
                    <CardContent className="p-3.5 text-sm text-rose-800">
                      {turn.error}
                    </CardContent>
                  </Card>
                </div>
              );
            }

            const parsed = turn.parsed;
            const responseMode: ResponseMode = parsed?.responseMode ?? "kpi_deep_dive";
            const modeMeta = RESPONSE_MODE_META[responseMode];
            const tableColumns =
              parsed && parsed.tableRows.length > 0
                ? Object.keys(parsed.tableRows[0])
                : [];
            const turnFb = feedbackMap[turn.id];
            const isTrendExpanded = Boolean(scalarTrendOpen[turn.id]);
            const isAdviceExpanded = Boolean(scalarAdviceOpen[turn.id]);
            const breachingRelated = parsed
              ? parsed.relatedKpis.filter(
                  (k) => k.level === "nghiem_trong" || k.level === "canh_bao"
                )
              : [];
            const hasScalarTrendOrRelated = Boolean(
              parsed &&
                (parsed.series.length > 0 ||
                  parsed.relatedKpis.length > 0 ||
                  parsed.anomalies.length > 0)
            );
            const hasScalarAdvice = Boolean(
              parsed && (parsed.adviceGroups.length > 0 || parsed.disclaimers.length > 0)
            );
            const abstentionChips =
              parsed && parsed.suggestedQuestions.length > 0
                ? parsed.suggestedQuestions
                : quickChips;

            return (
              <div key={turn.id} className="flex items-start gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Bot className="h-4 w-4" />
                </div>

                <Card className="w-full max-w-[92%] border-border bg-card shadow-sm">
                  <CardContent className="space-y-4 p-4">
                    {/* Header Metadata */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={modeMeta.variant} className="text-[11px]">
                          {modeMeta.label}
                        </Badge>
                        {parsed?.agentRoute && (
                          <Badge variant="secondary" className="font-mono text-[11px]">
                            {parsed.agentRoute}
                          </Badge>
                        )}
                        {parsed?.confidencePct !== null &&
                          parsed?.confidencePct !== undefined &&
                          !(responseMode === "abstention" && parsed.confidencePct === 0) && (
                            <Badge
                              variant={
                                parsed.confidencePct >= 80
                                  ? "success"
                                  : parsed.confidencePct >= 50
                                    ? "warning"
                                    : "outline"
                              }
                              className="font-mono text-[11px] tabular-nums"
                            >
                              Độ tin cậy: {parsed.confidencePct}%
                            </Badge>
                          )}
                      </div>
                      {turn.requestId && (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {turn.requestId}
                        </span>
                      )}
                    </div>

                    {/* 5-Mode Adaptive Body */}
                    {parsed && responseMode === "alert_triage" && (
                      <div className="space-y-4">
                        {parsed.summary && renderFormattedText(parsed.summary)}
                        {renderAlertTriageTable(parsed.tableRows, isSending, sendQuery)}
                        {renderAdviceBlock(parsed, "Khuyến nghị xử lý ưu tiên")}
                        {renderDrawers(parsed)}
                      </div>
                    )}

                    {parsed && responseMode === "scalar_fact" && (
                      <div className="space-y-3">
                        {parsed.summary && renderFormattedText(parsed.summary)}
                        {parsed.figures.length > 0
                          ? renderFiguresGrid(parsed.figures)
                          : renderDataTable(parsed.tableRows, tableColumns, 5)}

                        {(breachingRelated.length > 0 || parsed.adviceGroups.length > 0) && (
                          <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span>
                              {breachingRelated.length > 0 ? (
                                <>
                                  <strong>Lưu ý nhanh:</strong> {breachingRelated[0].name} đang ở
                                  mức{" "}
                                  <strong>
                                    {RELATED_KPI_LEVEL_META[breachingRelated[0].level].label}
                                  </strong>{" "}
                                  (
                                  {formatRelatedKpiValue(
                                    breachingRelated[0].value,
                                    breachingRelated[0].unit
                                  )}
                                  )
                                  {breachingRelated.length > 1
                                    ? ` và ${breachingRelated.length - 1} chỉ số liên quan khác`
                                    : ""}
                                  .
                                </>
                              ) : (
                                <>
                                  <strong>Lưu ý nhanh:</strong> Có{" "}
                                  {parsed.adviceGroups.reduce(
                                    (sum, g) => sum + g.actions.length,
                                    0
                                  )}{" "}
                                  khuyến nghị xử lý cần theo dõi.
                                </>
                              )}
                            </span>
                          </div>
                        )}

                        {(hasScalarTrendOrRelated || hasScalarAdvice) && (
                          <div className="flex flex-wrap items-center gap-2">
                            {hasScalarTrendOrRelated && (
                              <Button
                                type="button"
                                variant={isTrendExpanded ? "default" : "outline"}
                                size="sm"
                                onClick={() =>
                                  setScalarTrendOpen((prev) => ({
                                    ...prev,
                                    [turn.id]: !prev[turn.id],
                                  }))
                                }
                                className="h-8 gap-1.5 text-xs"
                              >
                                {isTrendExpanded
                                  ? "📉 Ẩn xu hướng & tương quan"
                                  : "📈 Xem xu hướng & tương quan"}
                              </Button>
                            )}
                            {hasScalarAdvice && (
                              <Button
                                type="button"
                                variant={isAdviceExpanded ? "default" : "outline"}
                                size="sm"
                                onClick={() =>
                                  setScalarAdviceOpen((prev) => ({
                                    ...prev,
                                    [turn.id]: !prev[turn.id],
                                  }))
                                }
                                className="h-8 gap-1.5 text-xs"
                              >
                                {isAdviceExpanded
                                  ? "🎯 Ẩn khuyến nghị xử lý"
                                  : "🎯 Xem khuyến nghị xử lý"}
                              </Button>
                            )}
                          </div>
                        )}

                        {isTrendExpanded &&
                          renderTrendAndRelatedBlock(parsed, isSending, sendQuery)}
                        {isAdviceExpanded && renderAdviceBlock(parsed)}
                        {renderDrawers(parsed)}
                      </div>
                    )}

                    {parsed && responseMode === "ranking_table" && (
                      <div className="space-y-3">
                        {parsed.summary && renderFormattedText(parsed.summary)}
                        {parsed.tableRows.length > 0 && tableColumns.length > 0 && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-medium text-muted-foreground">
                                Hiển thị {Math.min(parsed.tableRows.length, 50)} /{" "}
                                {parsed.tableRows.length} dòng
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => downloadCsvRows(parsed.tableRows, turn.id)}
                                className="h-8 gap-1.5 text-xs"
                              >
                                📥 Xuất CSV
                              </Button>
                            </div>
                            {renderDataTable(parsed.tableRows, tableColumns, 50)}
                          </div>
                        )}
                        {renderDrawers(parsed)}
                      </div>
                    )}

                    {parsed && responseMode === "kpi_deep_dive" && (
                      <div className="space-y-4">
                        {parsed.summary && renderFormattedText(parsed.summary)}
                        {renderFiguresGrid(parsed.figures)}
                        {renderDataTable(parsed.tableRows, tableColumns, 20)}
                        {renderTrendAndRelatedBlock(parsed, isSending, sendQuery)}
                        {renderAdviceBlock(parsed)}
                        {renderDrawers(parsed)}
                      </div>
                    )}

                    {parsed && responseMode === "abstention" && (
                      <div className="space-y-3">
                        <div className="flex items-start gap-2.5 rounded-md border border-sky-200 bg-sky-50/70 p-3.5 text-sm text-slate-800">
                          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                          <div className="space-y-1">
                            <div className="text-xs font-semibold uppercase tracking-wide text-sky-900">
                              Thông tin ngoài phạm vi dữ liệu hiện tại
                            </div>
                            {parsed.summary && renderFormattedText(parsed.summary)}
                          </div>
                        </div>

                        {abstentionChips.length > 0 && (
                          <div className="space-y-2 rounded-md border border-border bg-slate-50/60 p-3">
                            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              Bạn có thể hỏi thay thế
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {abstentionChips.map((chip) => (
                                <button
                                  key={chip}
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => void sendQuery(chip)}
                                  className="rounded-full border border-border bg-card px-3 py-1.5 text-left text-xs font-medium text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {chip}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {renderDrawers(parsed)}
                      </div>
                    )}

                    {/* Action Toolbar */}
                    {turn.requestId && (
                      <div className="space-y-2 border-t border-border pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              variant={turnFb === "up" ? "default" : "outline"}
                              size="sm"
                              disabled={Boolean(feedbackBusy[turn.id])}
                              onClick={() => void handleFeedback(turn, "up")}
                              className="h-8 gap-1 px-2.5 text-xs"
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                              Hữu ích
                            </Button>
                            <Button
                              type="button"
                              variant={turnFb === "down" ? "destructive" : "outline"}
                              size="sm"
                              disabled={Boolean(feedbackBusy[turn.id])}
                              onClick={() =>
                                setDownCommentOpen((prev) => ({
                                  ...prev,
                                  [turn.id]: !prev[turn.id],
                                }))
                              }
                              className="h-8 gap-1 px-2.5 text-xs"
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                              Chưa đạt
                            </Button>

                            {responseMode !== "abstention" &&
                              parsed?.kpiKeys.map((kKey) => {
                                const mapKey = `${turn.id}:${kKey}`;
                                const isPinned = Boolean(pinnedMap[mapKey]);
                                return (
                                  <Button
                                    key={kKey}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={Boolean(pinBusy[mapKey]) || isPinned}
                                    onClick={() => void handlePinKpi(turn.id, kKey)}
                                    className="h-8 gap-1 px-2.5 text-xs"
                                  >
                                    {isPinned ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <Pin className="h-3.5 w-3.5" />
                                    )}
                                    {isPinned ? `Đã ghim ${kKey}` : `Ghim ${kKey}`}
                                  </Button>
                                );
                              })}
                          </div>

                          {responseMode !== "abstention" && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => openActionModal(turn)}
                              className="h-8 gap-1.5 text-xs"
                            >
                              🎯 Tạo hành động
                            </Button>
                          )}
                        </div>

                        {turnFb && (
                          <div className="text-xs text-emerald-700">
                            {turnFb === "up"
                              ? "Đã ghi nhận đánh giá hữu ích."
                              : "Đã ghi nhận góp ý cải thiện."}
                          </div>
                        )}

                        {downCommentOpen[turn.id] && (
                          <div className="flex items-center gap-2 pt-1">
                            <Input
                              value={downComments[turn.id] ?? ""}
                              onChange={(e) =>
                                setDownComments((prev) => ({
                                  ...prev,
                                  [turn.id]: e.target.value,
                                }))
                              }
                              placeholder="Nhập góp ý chi tiết (tùy chọn)..."
                              className="h-8 text-xs"
                            />
                            <Button
                              type="button"
                              size="sm"
                              disabled={Boolean(feedbackBusy[turn.id])}
                              onClick={() =>
                                void handleFeedback(turn, "down", downComments[turn.id])
                              }
                              className="h-8 shrink-0 text-xs"
                            >
                              Gửi góp ý
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            );
          })
        )}

        {isSending && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground shadow-sm">
              Đang truy vấn số liệu và suy luận...
            </div>
          </div>
        )}
        <div ref={scrollBottomRef} />
      </div>

      {/* Bottom Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuery(inputValue);
        }}
        className="flex items-center gap-2 rounded-lg border border-border bg-card p-2.5 shadow-sm"
      >
        <Input
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Nhập câu hỏi phân tích kinh doanh (ví dụ: Dư nợ ngắn hạn hiện tại là bao nhiêu?)..."
          disabled={isSending}
          className="border-0 shadow-none focus-visible:ring-0"
        />
        <Button type="submit" disabled={isSending || !inputValue.trim()} className="gap-1.5">
          {isSending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          Gửi
        </Button>
      </form>

      {/* Create Action Dialog */}
      <Dialog open={actionDialogOpen} onOpenChange={setActionDialogOpen}>
        <DialogContent onClose={() => setActionDialogOpen(false)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-primary" />
              Tạo hành động từ hội thoại AI
            </DialogTitle>
            <DialogDescription>
              Khởi tạo hành động điều hành gắn với lượt trả lời{" "}
              <code className="font-mono text-xs">{actionSourceRef}</code>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateActionSubmit} className="mt-4 space-y-3">
            {actionApprovedList.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Chọn hành động được phê duyệt
                </label>
                <Select
                  value={actionTitle}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setActionTitle(nextTitle);
                    const matched = actionApprovedList.find((a) => a.title === nextTitle);
                    if (matched?.kpiKey) setActionKpiKey(matched.kpiKey);
                    if (matched?.level) setActionLevel(matched.level);
                  }}
                >
                  {actionApprovedList.map((item) => (
                    <option key={item.title} value={item.title}>
                      {item.title}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Tiêu đề hành động *
              </label>
              <Input
                value={actionTitle}
                onChange={(e) => setActionTitle(e.target.value)}
                placeholder="Nhập hoặc chọn hành động được phê duyệt..."
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Mã KPI *
                </label>
                {actionAvailableKpis.length > 0 ? (
                  <Select
                    value={actionKpiKey}
                    onChange={(e) => setActionKpiKey(e.target.value)}
                  >
                    {actionAvailableKpis.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    value={actionKpiKey}
                    onChange={(e) => setActionKpiKey(e.target.value)}
                    placeholder="vd: revenue_mtd"
                    required
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Mức độ
                </label>
                <Select
                  value={actionLevel}
                  onChange={(e) => setActionLevel(e.target.value as ActionLevel)}
                >
                  <option value="canh_bao">Cảnh báo</option>
                  <option value="nghiem_trong">Nghiêm trọng</option>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Hạn hoàn thành (tuỳ chọn)
                </label>
                <Input
                  type="date"
                  value={actionDueDate}
                  onChange={(e) => setActionDueDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Ghi chú (tuỳ chọn)
                </label>
                <Input
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder="Ghi chú giao việc..."
                />
              </div>
            </div>

            {actionFeedback && (
              <div
                className={cn(
                  "rounded-md border px-3 py-2 text-xs",
                  actionFeedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                )}
              >
                {actionFeedback.text}
              </div>
            )}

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
                  actionSubmitting || !actionTitle.trim() || !actionKpiKey.trim()
                }
              >
                {actionSubmitting ? "Đang tạo..." : "Xác nhận tạo"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
