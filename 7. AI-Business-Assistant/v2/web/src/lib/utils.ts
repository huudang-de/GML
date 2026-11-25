import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const ROLE_LABELS_VI: Record<string, string> = {
  ceo: "Tổng Giám đốc (CEO)",
  ke_toan_truong: "Kế toán trưởng",
  quan_ly_kho: "Quản lý kho",
  quan_tri_he_thong: "Quản trị hệ thống",
};

/**
 * Format VND currency in Vietnamese shorthand ("42,85 Tỷ ₫", "150,5 Triệu ₫", etc.).
 * Returns "—" cleanly for null, undefined, or non-finite values.
 */
export function formatVnd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }

  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) {
    const billions = val / 1_000_000_000;
    const formatted = new Intl.NumberFormat("vi-VN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(billions);
    return `${formatted} Tỷ ₫`;
  }

  if (abs >= 1_000_000) {
    const millions = val / 1_000_000;
    const formatted = new Intl.NumberFormat("vi-VN", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    }).format(millions);
    return `${formatted} Triệu ₫`;
  }

  const formatted = new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 0,
  }).format(val);
  return `${formatted} ₫`;
}

/**
 * Format percentage values in Vietnamese locale ("18,4%").
 * Returns "—" for null, undefined, or non-finite values.
 */
export function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "—";
  }
  const formatted = new Intl.NumberFormat("vi-VN", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(val);
  return `${formatted}%`;
}

/**
 * Format ISO timestamp to Vietnamese date-time "DD/MM/YYYY HH:mm".
 * Returns "—" for null, undefined, or invalid dates.
 */
export function formatViDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  const dd = pad(date.getDate());
  const mm = pad(date.getMonth() + 1);
  const yyyy = date.getFullYear();
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}
