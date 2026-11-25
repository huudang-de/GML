import type {
  ActionCreateRequest,
  ActionItem,
  ActionListResponse,
  ActionStatus,
  ActionUpdateRequest,
  AdminResetPasswordResponse,
  AdminRevokeSessionsResponse,
  AdminSessionDeleteResponse,
  AdminSessionListResponse,
  AdminUserCreateRequest,
  AdminUserCreateResponse,
  AdminUserItem,
  AdminUserListResponse,
  AdminUserUpdateRequest,
  AlertAckResponse,
  AlertListResponse,
  ApiErrorResponse,
  AuthEventListResponse,
  AuthenticatedUserInfo,
  ChangePasswordRequest,
  ChangePasswordResponse,
  ChatRequest,
  ChatResponse,
  DataProfile,
  FeedbackRequest,
  FeedbackResponse,
  HistoryDeleteResponse,
  HistoryListResponse,
  KpiValueResponse,
  LoginRequest,
  LoginResponse,
  OverviewResponse,
  PinDeleteResponse,
  PinItem,
  PinListResponse,
  SimulationRunResponse,
  SimulationStatusResponse,
} from "./types";

export class ApiClientError extends Error {
  status: number;
  errorCode: string;
  detailMessage: string;

  constructor(status: number, errorCode: string, detailMessage: string) {
    super(detailMessage);
    this.name = "ApiClientError";
    this.status = status;
    this.errorCode = errorCode;
    this.detailMessage = detailMessage;
  }
}

export interface ApiClientConfig {
  baseUrl?: string;
  getToken?: () => string | null;
  onUnauthorized?: () => void;
}

function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== "") {
      sp.set(key, String(val));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export class ApiClient {
  private baseUrl: string;
  private token: string | null = null;
  private getTokenFn?: () => string | null;
  private onUnauthorizedFn?: () => void;

  constructor(config: ApiClientConfig = {}) {
    this.baseUrl = config.baseUrl ?? "";
    this.getTokenFn = config.getToken;
    this.onUnauthorizedFn = config.onUnauthorized;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  setUnauthorizedHandler(handler: (() => void) | undefined): void {
    this.onUnauthorizedFn = handler;
  }

  private resolveToken(): string | null {
    if (this.getTokenFn) {
      return this.getTokenFn();
    }
    return this.token;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has("Content-Type") && init.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    const token = this.resolveToken();
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (!response.ok) {
      let errorCode = `HTTP_${response.status}`;
      let detailMessage = response.statusText || "Yêu cầu thất bại";

      try {
        const body = (await response.json()) as Partial<ApiErrorResponse> & {
          detail?: string;
          message?: string;
        };
        if (body?.error) {
          errorCode = body.error.code || errorCode;
          detailMessage = body.error.message || detailMessage;
        } else if (typeof body?.detail === "string") {
          detailMessage = body.detail;
        } else if (typeof body?.message === "string") {
          detailMessage = body.message;
        }
      } catch {
        // Ignore JSON parse error for non-JSON error responses
      }

      if (
        response.status === 401 &&
        path !== "/v1/auth/login" &&
        errorCode !== "INVALID_CREDENTIALS"
      ) {
        this.onUnauthorizedFn?.();
      }

      throw new ApiClientError(response.status, errorCode, detailMessage);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }

  // --------------------------------------------------------------------------
  // Auth (/v1/auth/*)
  // --------------------------------------------------------------------------

  login(payload: LoginRequest): Promise<LoginResponse> {
    return this.request<LoginResponse>("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  logout(): Promise<{ status: string }> {
    return this.request<{ status: string }>("/v1/auth/logout", {
      method: "POST",
    });
  }

  getMe(): Promise<AuthenticatedUserInfo> {
    return this.request<AuthenticatedUserInfo>("/v1/auth/me");
  }

  changePassword(payload: ChangePasswordRequest): Promise<ChangePasswordResponse> {
    return this.request<ChangePasswordResponse>("/v1/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  // --------------------------------------------------------------------------
  // Overview & KPI (/v1/overview, /v1/kpi/*)
  // --------------------------------------------------------------------------

  getOverview(profile?: DataProfile): Promise<OverviewResponse> {
    return this.request<OverviewResponse>(`/v1/overview${buildQuery({ profile })}`);
  }

  getKpi(
    key: string,
    opts?: { profile?: DataProfile; include?: "series" }
  ): Promise<KpiValueResponse> {
    return this.request<KpiValueResponse>(
      `/v1/kpi/${encodeURIComponent(key)}${buildQuery({
        profile: opts?.profile,
        include: opts?.include,
      })}`
    );
  }

  // --------------------------------------------------------------------------
  // Alerts (/v1/alerts/*)
  // --------------------------------------------------------------------------

  listAlerts(opts?: {
    domain?: string;
    severity?: string;
    status?: "open" | "acked";
    profile?: DataProfile;
    dedup?: boolean;
  }): Promise<AlertListResponse> {
    return this.request<AlertListResponse>(
      `/v1/alerts${buildQuery({
        domain: opts?.domain,
        severity: opts?.severity,
        status: opts?.status,
        profile: opts?.profile,
        dedup: opts?.dedup,
      })}`
    );
  }

  ackAlert(alertId: number, profile?: DataProfile): Promise<AlertAckResponse> {
    return this.request<AlertAckResponse>(
      `/v1/alerts/${alertId}/ack${buildQuery({ profile })}`,
      { method: "POST" }
    );
  }

  // --------------------------------------------------------------------------
  // Chat (/v1/chat)
  // --------------------------------------------------------------------------

  chat(payload: ChatRequest): Promise<ChatResponse> {
    return this.request<ChatResponse>("/v1/chat", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  // --------------------------------------------------------------------------
  // Actions (/v1/actions/*)
  // --------------------------------------------------------------------------

  listActions(opts?: {
    status?: ActionStatus;
    profile?: DataProfile;
  }): Promise<ActionListResponse> {
    return this.request<ActionListResponse>(
      `/v1/actions${buildQuery({ status: opts?.status, profile: opts?.profile })}`
    );
  }

  createAction(
    payload: ActionCreateRequest,
    profile?: DataProfile
  ): Promise<ActionItem> {
    return this.request<ActionItem>(`/v1/actions${buildQuery({ profile })}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  updateAction(
    actionId: number,
    payload: ActionUpdateRequest,
    profile?: DataProfile
  ): Promise<ActionItem> {
    return this.request<ActionItem>(
      `/v1/actions/${actionId}${buildQuery({ profile })}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    );
  }

  // --------------------------------------------------------------------------
  // Pins (/v1/pins/*)
  // --------------------------------------------------------------------------

  listPins(profile?: DataProfile): Promise<PinListResponse> {
    return this.request<PinListResponse>(`/v1/pins${buildQuery({ profile })}`);
  }

  addPin(kpiKey: string, profile?: DataProfile): Promise<PinItem> {
    return this.request<PinItem>(`/v1/pins${buildQuery({ profile })}`, {
      method: "POST",
      body: JSON.stringify({ kpi_key: kpiKey }),
    });
  }

  removePin(kpiKey: string, profile?: DataProfile): Promise<PinDeleteResponse> {
    return this.request<PinDeleteResponse>(
      `/v1/pins/${encodeURIComponent(kpiKey)}${buildQuery({ profile })}`,
      { method: "DELETE" }
    );
  }

  // --------------------------------------------------------------------------
  // Feedback & History (/v1/feedback, /v1/history)
  // --------------------------------------------------------------------------

  submitFeedback(
    payload: FeedbackRequest,
    profile?: DataProfile
  ): Promise<FeedbackResponse> {
    return this.request<FeedbackResponse>(
      `/v1/feedback${buildQuery({ profile })}`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  }

  getHistory(opts?: {
    sessionId?: string;
    limit?: number;
    profile?: DataProfile;
  }): Promise<HistoryListResponse> {
    return this.request<HistoryListResponse>(
      `/v1/history${buildQuery({
        session_id: opts?.sessionId,
        limit: opts?.limit,
        profile: opts?.profile,
      })}`
    );
  }

  clearHistory(opts?: {
    sessionId?: string;
    profile?: DataProfile;
  }): Promise<HistoryDeleteResponse> {
    return this.request<HistoryDeleteResponse>(
      `/v1/history${buildQuery({
        session_id: opts?.sessionId,
        profile: opts?.profile,
      })}`,
      { method: "DELETE" }
    );
  }

  // --------------------------------------------------------------------------
  // Admin (/v1/admin/*)
  // --------------------------------------------------------------------------

  adminListUsers(opts?: {
    q?: string;
    role?: string;
    isActive?: boolean;
  }): Promise<AdminUserListResponse> {
    return this.request<AdminUserListResponse>(
      `/v1/admin/users${buildQuery({
        q: opts?.q,
        role: opts?.role,
        is_active: opts?.isActive,
      })}`
    );
  }

  adminCreateUser(
    payload: AdminUserCreateRequest
  ): Promise<AdminUserCreateResponse> {
    return this.request<AdminUserCreateResponse>("/v1/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  adminUpdateUser(
    userId: string,
    payload: AdminUserUpdateRequest
  ): Promise<AdminUserItem> {
    return this.request<AdminUserItem>(
      `/v1/admin/users/${encodeURIComponent(userId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    );
  }

  adminResetPassword(userId: string): Promise<AdminResetPasswordResponse> {
    return this.request<AdminResetPasswordResponse>(
      `/v1/admin/users/${encodeURIComponent(userId)}/reset-password`,
      { method: "POST" }
    );
  }

  adminUnlockUser(userId: string): Promise<AdminUserItem> {
    return this.request<AdminUserItem>(
      `/v1/admin/users/${encodeURIComponent(userId)}/unlock`,
      { method: "POST" }
    );
  }

  adminRevokeUserSessions(userId: string): Promise<AdminRevokeSessionsResponse> {
    return this.request<AdminRevokeSessionsResponse>(
      `/v1/admin/users/${encodeURIComponent(userId)}/revoke-sessions`,
      { method: "POST" }
    );
  }

  adminListSessions(userId?: string): Promise<AdminSessionListResponse> {
    return this.request<AdminSessionListResponse>(
      `/v1/admin/sessions${buildQuery({ user_id: userId })}`
    );
  }

  adminRevokeSession(sessionId: number): Promise<AdminSessionDeleteResponse> {
    return this.request<AdminSessionDeleteResponse>(
      `/v1/admin/sessions/${sessionId}`,
      { method: "DELETE" }
    );
  }

  adminListAuthEvents(opts?: {
    userId?: string;
    eventType?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
  }): Promise<AuthEventListResponse> {
    return this.request<AuthEventListResponse>(
      `/v1/admin/auth-events${buildQuery({
        user_id: opts?.userId,
        event_type: opts?.eventType,
        date_from: opts?.dateFrom,
        date_to: opts?.dateTo,
        limit: opts?.limit,
      })}`
    );
  }

  adminGetSimulationStatus(): Promise<SimulationStatusResponse> {
    return this.request<SimulationStatusResponse>("/v1/admin/simulation/status");
  }

  adminRunSimulation(seed = 42): Promise<SimulationRunResponse> {
    return this.request<SimulationRunResponse>("/v1/admin/simulation/run", {
      method: "POST",
      body: JSON.stringify({ seed }),
    });
  }
}

export const apiClient = new ApiClient();
