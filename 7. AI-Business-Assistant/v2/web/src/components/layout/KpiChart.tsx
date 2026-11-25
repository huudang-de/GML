import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SeriesPoint } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatKpiValue, normalizeSeries } from "@/pages/businessHelpers";

const NAVY_COLOR = "#1E2A38";
const CRIMSON_COLOR = "#B83A2E";

export interface KpiChartProps {
  data: SeriesPoint[] | unknown;
  variant?: "bar" | "line";
  compact?: boolean;
  height?: number;
  unit?: string | null;
  threshold?: number | null;
  className?: string;
}

interface TooltipPayloadItem {
  value?: number;
  payload?: {
    label: string;
    value: number;
    isLatest: boolean;
  };
}

function ChartTooltip({
  active,
  payload,
  unit,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  unit?: string | null;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-md">
      <div className="font-medium text-muted-foreground">{item.label}</div>
      <div className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
        {formatKpiValue(item.value, unit)}
      </div>
    </div>
  );
}

export function KpiChart({
  data,
  variant = "bar",
  compact = false,
  height,
  unit,
  threshold,
  className,
}: KpiChartProps) {
  const points = normalizeSeries(data);
  const resolvedHeight = height ?? (compact ? 72 : 240);

  if (points.length === 0) {
    return (
      <div
        style={{ height: resolvedHeight }}
        className={cn(
          "flex items-center justify-center rounded-md border border-dashed border-border bg-muted/30 text-xs text-muted-foreground",
          className
        )}
      >
        Chưa có dữ liệu chuỗi thời gian
      </div>
    );
  }

  const showThreshold =
    typeof threshold === "number" && Number.isFinite(threshold);

  return (
    <div style={{ height: resolvedHeight }} className={cn("w-full", className)}>
      <ResponsiveContainer width="100%" height="100%">
        {variant === "line" ? (
          <LineChart
            data={points}
            margin={
              compact
                ? { top: 4, right: 4, bottom: 2, left: 4 }
                : { top: 10, right: 16, bottom: 4, left: 4 }
            }
          >
            {!compact && (
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            )}
            {!compact && (
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "#64748B" }}
                tickLine={false}
                axisLine={{ stroke: "#E2E8F0" }}
              />
            )}
            {!compact && (
              <YAxis
                tick={{ fontSize: 11, fill: "#64748B" }}
                tickLine={false}
                axisLine={false}
                width={56}
                tickFormatter={(val: number) =>
                  new Intl.NumberFormat("vi-VN", {
                    notation: "compact",
                    maximumFractionDigits: 1,
                  }).format(val)
                }
              />
            )}
            <Tooltip content={<ChartTooltip unit={unit} />} />
            {showThreshold && (
              <ReferenceLine
                y={threshold}
                stroke={CRIMSON_COLOR}
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
            )}
            <Line
              type="monotone"
              dataKey="value"
              stroke={NAVY_COLOR}
              strokeWidth={compact ? 2 : 2.5}
              dot={(props) => {
                const { cx, cy, index, payload } = props as {
                  cx?: number;
                  cy?: number;
                  index?: number;
                  payload?: { isLatest?: boolean; label?: string };
                };
                const key = `dot-${index ?? 0}`;
                if (cx === undefined || cy === undefined) return <g key={key} />;
                if (compact && !payload?.isLatest) return <g key={key} />;
                return (
                  <circle
                    key={key}
                    cx={cx}
                    cy={cy}
                    r={payload?.isLatest ? 4 : 2.5}
                    fill={payload?.isLatest ? CRIMSON_COLOR : NAVY_COLOR}
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                  />
                );
              }}
              activeDot={{ r: 5, fill: CRIMSON_COLOR }}
            />
          </LineChart>
        ) : (
          <BarChart
            data={points}
            margin={
              compact
                ? { top: 4, right: 2, bottom: 2, left: 2 }
                : { top: 10, right: 16, bottom: 4, left: 4 }
            }
          >
            {!compact && (
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            )}
            {!compact && (
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "#64748B" }}
                tickLine={false}
                axisLine={{ stroke: "#E2E8F0" }}
              />
            )}
            {!compact && (
              <YAxis
                tick={{ fontSize: 11, fill: "#64748B" }}
                tickLine={false}
                axisLine={false}
                width={56}
                tickFormatter={(val: number) =>
                  new Intl.NumberFormat("vi-VN", {
                    notation: "compact",
                    maximumFractionDigits: 1,
                  }).format(val)
                }
              />
            )}
            <Tooltip
              cursor={{ fill: "rgba(148, 163, 184, 0.12)" }}
              content={<ChartTooltip unit={unit} />}
            />
            {showThreshold && (
              <ReferenceLine
                y={threshold}
                stroke={CRIMSON_COLOR}
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
            )}
            <Bar dataKey="value" radius={[3, 3, 0, 0]} maxBarSize={compact ? 18 : 36}>
              {points.map((entry, idx) => (
                <Cell
                  key={`${entry.label}-${idx}`}
                  fill={entry.isLatest ? CRIMSON_COLOR : NAVY_COLOR}
                />
              ))}
            </Bar>
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
