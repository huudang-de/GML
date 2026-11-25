import { ApiClientError } from "../lib/api";
import type { AuthenticatedUserInfo, DataProfile } from "../lib/types";

export const SESSION_COOKIE_NAME = "gml_session";
export const SESSION_MAX_AGE_SECONDS = 43200; // 12 hours
export const SESSION_EXPIRED_MESSAGE =
  "Phiên đăng nhập đã hết hạn hoặc đã bị thu hồi. Vui lòng đăng nhập lại.";

export const BUSINESS_ROUTES = [
  "/overview",
  "/alerts",
  "/chat",
  "/actions",
  "/history",
] as const;

export const ADMIN_ROUTES = ["/admin"] as const;

export function isAdminRole(role: string | null | undefined): boolean {
  return role === "quan_tri_he_thong";
}

export function clampActiveProfile(
  requested: string | null | undefined,
  allowedProfiles: DataProfile[] | undefined
): DataProfile {
  const allowed =
    allowedProfiles && allowedProfiles.length > 0 ? allowedProfiles : (["real"] as DataProfile[]);
  if (requested && (allowed as string[]).includes(requested)) {
    return requested as DataProfile;
  }
  return allowed[0] ?? "real";
}

export function getDefaultRouteForUser(user: AuthenticatedUserInfo | null): string {
  if (!user) return "/login";
  if (user.must_change_password) return "/change-password";
  return isAdminRole(user.role) ? "/admin" : "/overview";
}

export function resolveRouteAccess(
  user: AuthenticatedUserInfo | null,
  pathname: string
): { allowed: boolean; redirectTo: string | null } {
  const cleanPath = pathname.split("?")[0] || "/";

  if (!user) {
    if (cleanPath === "/login") {
      return { allowed: true, redirectTo: null };
    }
    return { allowed: false, redirectTo: "/login" };
  }

  if (user.must_change_password) {
    if (cleanPath === "/change-password") {
      return { allowed: true, redirectTo: null };
    }
    return { allowed: false, redirectTo: "/change-password" };
  }

  if (cleanPath === "/change-password") {
    return { allowed: true, redirectTo: null };
  }

  if (isAdminRole(user.role)) {
    if ((ADMIN_ROUTES as readonly string[]).includes(cleanPath)) {
      return { allowed: true, redirectTo: null };
    }
    return { allowed: false, redirectTo: "/admin" };
  }

  if ((BUSINESS_ROUTES as readonly string[]).includes(cleanPath)) {
    return { allowed: true, redirectTo: null };
  }

  return { allowed: false, redirectTo: "/overview" };
}

export interface SessionRestoreResult {
  status: "authenticated" | "unauthenticated" | "transient_error";
  user: AuthenticatedUserInfo | null;
  token: string | null;
  flashError: string | null;
  transientError: string | null;
}

export async function restoreSessionFromApi(
  token: string | null,
  fetchMe: () => Promise<AuthenticatedUserInfo>,
  clearToken: () => void
): Promise<SessionRestoreResult> {
  if (!token) {
    return {
      status: "unauthenticated",
      user: null,
      token: null,
      flashError: null,
      transientError: null,
    };
  }

  try {
    const user = await fetchMe();
    return {
      status: "authenticated",
      user,
      token,
      flashError: null,
      transientError: null,
    };
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 401) {
      clearToken();
      return {
        status: "unauthenticated",
        user: null,
        token: null,
        flashError: SESSION_EXPIRED_MESSAGE,
        transientError: null,
      };
    }

    const detail =
      err instanceof ApiClientError
        ? err.detailMessage
        : err instanceof Error
          ? err.message
          : "Không thể kết nối đến máy chủ xác thực.";

    return {
      status: "transient_error",
      user: null,
      token,
      flashError: null,
      transientError: `Không thể xác thực phiên làm việc (${detail}). Vui lòng thử lại.`,
    };
  }
}

export function validateNistPassword(password: string): string | null {
  if (password.length < 10 || password.length > 128) {
    return "Mật khẩu phải có từ 10 đến 128 ký tự.";
  }
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigit = /\d/.test(password);
  if (!hasLetter || !hasDigit) {
    return "Mật khẩu phải bao gồm cả chữ cái và chữ số (chuẩn NIST 800-63B).";
  }
  return null;
}

export function persistSessionToken(token: string): void {
  if (typeof document !== "undefined") {
    document.cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(
      token
    )}; path=/; max-age=${SESSION_MAX_AGE_SECONDS}; SameSite=Lax`;
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(SESSION_COOKIE_NAME, token);
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function readSessionToken(): string | null {
  if (typeof document !== "undefined") {
    const prefix = `${SESSION_COOKIE_NAME}=`;
    const parts = document.cookie.split(";").map((c) => c.trim());
    for (const part of parts) {
      if (part.startsWith(prefix)) {
        const val = decodeURIComponent(part.slice(prefix.length));
        if (val) return val;
      }
    }
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      return window.localStorage.getItem(SESSION_COOKIE_NAME);
    } catch {
      return null;
    }
  }
  return null;
}

export function clearSessionToken(): void {
  if (typeof document !== "undefined") {
    document.cookie = `${SESSION_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.removeItem(SESSION_COOKIE_NAME);
    } catch {
      // Ignore storage errors
    }
  }
}
