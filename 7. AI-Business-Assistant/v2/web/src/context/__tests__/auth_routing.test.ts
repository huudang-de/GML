import { describe, expect, it, vi } from "vitest";
import { ApiClientError } from "../../lib/api";
import type { AuthenticatedUserInfo } from "../../lib/types";
import {
  clampActiveProfile,
  getDefaultRouteForUser,
  isAdminRole,
  resolveRouteAccess,
  restoreSessionFromApi,
  SESSION_EXPIRED_MESSAGE,
  validateNistPassword,
} from "../authHelpers";

const ceoUser: AuthenticatedUserInfo = {
  user_id: "u-ceo",
  username: "ceo",
  display_name: "Nguyễn Văn A",
  role: "ceo",
  allowed_profiles: ["real", "synth"],
  must_change_password: false,
};

const warehouseSingleProfileUser: AuthenticatedUserInfo = {
  user_id: "u-kho",
  username: "kho",
  display_name: "Trần Thị B",
  role: "quan_ly_kho",
  allowed_profiles: ["real"],
  must_change_password: false,
};

const adminUser: AuthenticatedUserInfo = {
  user_id: "u-admin",
  username: "admin",
  display_name: "Quản trị viên",
  role: "quan_tri_he_thong",
  allowed_profiles: ["real", "synth"],
  must_change_password: false,
};

describe("authHelpers — profile clamping", () => {
  it("keeps requested profile when included in allowed_profiles", () => {
    expect(clampActiveProfile("synth", ["real", "synth"])).toBe("synth");
    expect(clampActiveProfile("real", ["real", "synth"])).toBe("real");
  });

  it("clamps to first allowed_profile when requested profile is disallowed", () => {
    expect(clampActiveProfile("synth", ["real"])).toBe("real");
    expect(clampActiveProfile("real", ["synth"])).toBe("synth");
    expect(clampActiveProfile(null, ["real"])).toBe("real");
    expect(clampActiveProfile(undefined, [])).toBe("real");
  });
});

describe("authHelpers — strict role separation & route guarding", () => {
  it("identifies quan_tri_he_thong as admin only", () => {
    expect(isAdminRole("quan_tri_he_thong")).toBe(true);
    expect(isAdminRole("ceo")).toBe(false);
    expect(isAdminRole("ke_toan_truong")).toBe(false);
    expect(isAdminRole("quan_ly_kho")).toBe(false);
  });

  it("routes unauthenticated users to /login", () => {
    expect(getDefaultRouteForUser(null)).toBe("/login");
    expect(resolveRouteAccess(null, "/overview")).toEqual({
      allowed: false,
      redirectTo: "/login",
    });
    expect(resolveRouteAccess(null, "/login")).toEqual({
      allowed: true,
      redirectTo: null,
    });
  });

  it("forces must_change_password users to /change-password", () => {
    const mustChangeUser: AuthenticatedUserInfo = {
      ...ceoUser,
      must_change_password: true,
    };
    expect(getDefaultRouteForUser(mustChangeUser)).toBe("/change-password");
    expect(resolveRouteAccess(mustChangeUser, "/overview")).toEqual({
      allowed: false,
      redirectTo: "/change-password",
    });
    expect(resolveRouteAccess(mustChangeUser, "/admin")).toEqual({
      allowed: false,
      redirectTo: "/change-password",
    });
    expect(resolveRouteAccess(mustChangeUser, "/change-password")).toEqual({
      allowed: true,
      redirectTo: null,
    });
  });

  it("routes quan_tri_he_thong exclusively to /admin and blocks business routes", () => {
    expect(getDefaultRouteForUser(adminUser)).toBe("/admin");
    expect(resolveRouteAccess(adminUser, "/admin")).toEqual({
      allowed: true,
      redirectTo: null,
    });
    for (const bizRoute of ["/overview", "/alerts", "/chat", "/actions", "/history"]) {
      expect(resolveRouteAccess(adminUser, bizRoute)).toEqual({
        allowed: false,
        redirectTo: "/admin",
      });
    }
  });

  it("routes business roles to business routes and blocks /admin even if ?role= is in URL", () => {
    expect(getDefaultRouteForUser(warehouseSingleProfileUser)).toBe("/overview");
    expect(
      resolveRouteAccess(warehouseSingleProfileUser, "/overview?role=quan_tri_he_thong")
    ).toEqual({
      allowed: true,
      redirectTo: null,
    });
    expect(
      resolveRouteAccess(warehouseSingleProfileUser, "/admin?role=quan_tri_he_thong")
    ).toEqual({
      allowed: false,
      redirectTo: "/overview",
    });
  });
});

describe("authHelpers — session restore state machine (200 / 401 / 503)", () => {
  it("restores authenticated user on 200 OK", async () => {
    const clearToken = vi.fn();
    const res = await restoreSessionFromApi("tok-123", async () => ceoUser, clearToken);
    expect(res).toEqual({
      status: "authenticated",
      user: ceoUser,
      token: "tok-123",
      flashError: null,
      transientError: null,
    });
    expect(clearToken).not.toHaveBeenCalled();
  });

  it("clears token and sets Vietnamese flashError on 401", async () => {
    const clearToken = vi.fn();
    const res = await restoreSessionFromApi(
      "tok-expired",
      async () => {
        throw new ApiClientError(401, "UNAUTHORIZED", "Invalid token");
      },
      clearToken
    );
    expect(res).toEqual({
      status: "unauthenticated",
      user: null,
      token: null,
      flashError: SESSION_EXPIRED_MESSAGE,
      transientError: null,
    });
    expect(clearToken).toHaveBeenCalledTimes(1);
  });

  it("preserves token and sets transientError on 503 / network errors", async () => {
    const clearToken = vi.fn();
    const res = await restoreSessionFromApi(
      "tok-valid",
      async () => {
        throw new ApiClientError(503, "SERVICE_UNAVAILABLE", "Database busy");
      },
      clearToken
    );
    expect(res.status).toBe("transient_error");
    expect(res.token).toBe("tok-valid");
    expect(res.user).toBeNull();
    expect(res.flashError).toBeNull();
    expect(res.transientError).toContain("Database busy");
    expect(clearToken).not.toHaveBeenCalled();
  });

  it("preserves token on generic network Error (non-401)", async () => {
    const clearToken = vi.fn();
    const res = await restoreSessionFromApi(
      "tok-valid",
      async () => {
        throw new Error("Failed to fetch");
      },
      clearToken
    );
    expect(res.status).toBe("transient_error");
    expect(res.token).toBe("tok-valid");
    expect(clearToken).not.toHaveBeenCalled();
  });
});

describe("authHelpers — NIST 800-63B password validation", () => {
  it("accepts 10-128 char passwords with both letters and digits", () => {
    expect(validateNistPassword("MinhLong2026")).toBeNull();
  });

  it("rejects short, missing-digit, or missing-letter passwords", () => {
    expect(validateNistPassword("Abc123")).not.toBeNull();
    expect(validateNistPassword("abcdefghijkl")).not.toBeNull();
    expect(validateNistPassword("12345678901")).not.toBeNull();
  });
});
