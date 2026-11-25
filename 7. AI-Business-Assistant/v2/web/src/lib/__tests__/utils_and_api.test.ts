import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClient, ApiClientError } from "../api";
import { formatPct, formatViDateTime, formatVnd, ROLE_LABELS_VI } from "../utils";

describe("Vietnamese formatters", () => {
  it("formats VND billions and handles null/undefined/NaN safely", () => {
    expect(formatVnd(42_850_000_000)).toBe("42,85 Tỷ ₫");
    expect(formatVnd(null)).toBe("—");
    expect(formatVnd(undefined)).toBe("—");
    expect(formatVnd(Number.NaN)).toBe("—");
  });

  it("formats percentages and handles null/NaN safely", () => {
    expect(formatPct(18.4)).toBe("18,4%");
    expect(formatPct(null)).toBe("—");
    expect(formatPct(Number.NaN)).toBe("—");
  });

  it("formats ISO datetime to DD/MM/YYYY HH:mm", () => {
    const dt = new Date(2026, 10, 25, 9, 5, 0).toISOString();
    expect(formatViDateTime(dt)).toBe("25/11/2026 09:05");
    expect(formatViDateTime(null)).toBe("—");
    expect(formatViDateTime("not-a-date")).toBe("—");
  });

  it("exposes Vietnamese role labels", () => {
    expect(ROLE_LABELS_VI.ceo).toBe("Tổng Giám đốc (CEO)");
    expect(ROLE_LABELS_VI.quan_tri_he_thong).toBe("Quản trị hệ thống");
  });
});

describe("ApiClient error and 401 handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("triggers onUnauthorized on HTTP 401 and attaches Bearer token", async () => {
    const onUnauthorized = vi.fn();
    const client = new ApiClient({
      getToken: () => "test-token-123",
      onUnauthorized,
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "UNAUTHORIZED",
            message: "Phiên đăng nhập đã hết hạn.",
            request_id: "req-1",
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(client.getMe()).rejects.toMatchObject({
      name: "ApiClientError",
      status: 401,
      errorCode: "UNAUTHORIZED",
      detailMessage: "Phiên đăng nhập đã hết hạn.",
    });

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer test-token-123");
  });

  it("does NOT trigger onUnauthorized on HTTP 503", async () => {
    const onUnauthorized = vi.fn();
    const client = new ApiClient({
      getToken: () => "test-token-123",
      onUnauthorized,
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Hệ thống đang bảo trì.",
            request_id: "req-2",
          },
        }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(client.getMe()).rejects.toBeInstanceOf(ApiClientError);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
