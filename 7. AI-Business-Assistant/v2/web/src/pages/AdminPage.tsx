import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Settings2,
  Shield,
  ShieldAlert,
  Unlock,
  UserCheck,
  Users,
  X,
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
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { apiClient, ApiClientError } from "@/lib/api";
import type {
  AdminSessionItem,
  AdminUserItem,
  AuthEventItem,
  DataProfile,
  SimulationRunResponse,
  SimulationStatusResponse,
  UserRole,
} from "@/lib/types";
import { formatViDateTime, ROLE_LABELS_VI } from "@/lib/utils";
import {
  AUTH_EVENT_TYPES,
  canModifyTargetUser,
  filterAdminSessions,
  filterAuthEvents,
  formatAllowedProfiles,
  formatAuthEventDetail,
  getAdminUserStatus,
  PROFILE_OPTIONS,
  ROLE_OPTIONS,
} from "@/pages/chatAndAdminHelpers";

export {
  canModifyTargetUser,
  filterAdminSessions,
  filterAuthEvents,
  formatAllowedProfiles,
  formatAuthEventDetail,
  getAdminUserStatus,
} from "@/pages/chatAndAdminHelpers";

interface TempPasswordBanner {
  username: string;
  password: string;
}

export function AdminPage() {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState("users");

  // --------------------------------------------------------------------------
  // Tab 1: Users
  // --------------------------------------------------------------------------
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [activeFilter, setActiveFilter] = useState<"all" | "active" | "inactive">("all");
  const [userFlash, setUserFlash] = useState<string | null>(null);
  const [tempPasswordBanner, setTempPasswordBanner] =
    useState<TempPasswordBanner | null>(null);
  const [copiedTempPw, setCopiedTempPw] = useState(false);

  // Create User Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("ceo");
  const [newProfiles, setNewProfiles] = useState<DataProfile[]>(["real", "synth"]);
  const [newMustChangePw, setNewMustChangePw] = useState(true);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Detail / Edit User Dialog
  const [selectedUser, setSelectedUser] = useState<AdminUserItem | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<UserRole>("ceo");
  const [editProfiles, setEditProfiles] = useState<DataProfile[]>(["real"]);
  const [editIsActive, setEditIsActive] = useState(true);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // --------------------------------------------------------------------------
  // Tab 2: Sessions
  // --------------------------------------------------------------------------
  const [sessions, setSessions] = useState<AdminSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionSearch, setSessionSearch] = useState("");
  const [activeOnlySessions, setActiveOnlySessions] = useState(true);
  const [sessionFlash, setSessionFlash] = useState<string | null>(null);
  const [revokingSessionId, setRevokingSessionId] = useState<number | null>(null);

  // --------------------------------------------------------------------------
  // Tab 3: Simulation (synth)
  // --------------------------------------------------------------------------
  const [simStatus, setSimStatus] = useState<SimulationStatusResponse | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simSeed, setSimSeed] = useState("42");
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<SimulationRunResponse | null>(null);

  // --------------------------------------------------------------------------
  // Tab 4: Audit Logs (auth_audit_log)
  // --------------------------------------------------------------------------
  const [auditEvents, setAuditEvents] = useState<AuthEventItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditEventType, setAuditEventType] = useState("all");
  const [auditSearch, setAuditSearch] = useState("");

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const isActiveParam =
        activeFilter === "active"
          ? true
          : activeFilter === "inactive"
            ? false
            : undefined;
      const res = await apiClient.adminListUsers({
        q: userSearch.trim() || undefined,
        role: roleFilter === "all" ? undefined : roleFilter,
        isActive: isActiveParam,
      });
      setUsers(res.users);
    } catch (err) {
      setUsersError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không tải được danh sách người dùng."
      );
    } finally {
      setUsersLoading(false);
    }
  }, [userSearch, roleFilter, activeFilter]);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await apiClient.adminListSessions();
      setSessions(res.sessions);
    } catch (err) {
      setSessionsError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không tải được danh sách phiên đăng nhập."
      );
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const loadSimStatus = useCallback(async () => {
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await apiClient.adminGetSimulationStatus();
      setSimStatus(res);
    } catch (err) {
      setSimError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không tải được trạng thái dữ liệu mô phỏng."
      );
    } finally {
      setSimLoading(false);
    }
  }, []);

  const loadAuditEvents = useCallback(async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await apiClient.adminListAuthEvents({
        eventType: auditEventType === "all" ? undefined : auditEventType,
        limit: 100,
      });
      setAuditEvents(res.events);
    } catch (err) {
      setAuditError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không tải được nhật ký truy cập."
      );
    } finally {
      setAuditLoading(false);
    }
  }, [auditEventType]);

  useEffect(() => {
    if (activeTab === "users") {
      void loadUsers();
    } else if (activeTab === "sessions") {
      void loadSessions();
    } else if (activeTab === "simulation") {
      void loadSimStatus();
    } else if (activeTab === "audit") {
      void loadAuditEvents();
    }
  }, [activeTab, loadUsers, loadSessions, loadSimStatus, loadAuditEvents]);

  const filteredSessions = useMemo(
    () =>
      filterAdminSessions(sessions, {
        activeOnly: activeOnlySessions,
        q: sessionSearch,
      }),
    [sessions, activeOnlySessions, sessionSearch]
  );

  const filteredAuditEvents = useMemo(
    () =>
      filterAuthEvents(auditEvents, {
        eventType: auditEventType,
        q: auditSearch,
      }),
    [auditEvents, auditEventType, auditSearch]
  );

  const handleCopyTempPassword = async () => {
    if (!tempPasswordBanner?.password) return;
    try {
      await navigator.clipboard.writeText(tempPasswordBanner.password);
      setCopiedTempPw(true);
      setTimeout(() => setCopiedTempPw(false), 2000);
    } catch {
      // Fallback ignored in non-HTTPS environments
    }
  };

  const toggleProfile = (
    list: DataProfile[],
    setter: React.Dispatch<React.SetStateAction<DataProfile[]>>,
    profile: DataProfile
  ) => {
    if (list.includes(profile)) {
      if (list.length === 1) return; // keep at least one profile
      setter(list.filter((p) => p !== profile));
    } else {
      setter([...list, profile]);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || !newDisplayName.trim()) {
      setCreateError("Vui lòng nhập Tên đăng nhập và Họ tên.");
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    try {
      const res = await apiClient.adminCreateUser({
        username: newUsername.trim(),
        display_name: newDisplayName.trim(),
        email: newEmail.trim() || null,
        role: newRole,
        allowed_profiles: newProfiles.length > 0 ? newProfiles : ["real"],
        must_change_password: newMustChangePw,
      });
      setTempPasswordBanner({
        username: res.user.username,
        password: res.temporary_password,
      });
      setCopiedTempPw(false);
      setUserFlash(`Đã tạo tài khoản '${res.user.username}'.`);
      setCreateOpen(false);
      setNewUsername("");
      setNewDisplayName("");
      setNewEmail("");
      setNewRole("ceo");
      setNewProfiles(["real", "synth"]);
      setNewMustChangePw(true);
      await loadUsers();
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.detailMessage : "Không thể tạo tài khoản."
      );
    } finally {
      setCreateBusy(false);
    }
  };

  const openUserDetail = (u: AdminUserItem) => {
    setSelectedUser(u);
    setEditDisplayName(u.display_name);
    setEditEmail(u.email ?? "");
    setEditRole((u.role as UserRole) || "ceo");
    setEditProfiles(
      u.allowed_profiles.length > 0 ? [...u.allowed_profiles] : ["real"]
    );
    setEditIsActive(u.is_active);
    setDetailError(null);
  };

  const targetGuard = canModifyTargetUser(currentUser?.user_id, selectedUser?.user_id);

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setDetailBusy(true);
    setDetailError(null);
    try {
      await apiClient.adminUpdateUser(selectedUser.user_id, {
        display_name: editDisplayName.trim() || selectedUser.display_name,
        email: editEmail.trim() || null,
        role: targetGuard.canChangeRole ? editRole : null,
        allowed_profiles: editProfiles.length > 0 ? editProfiles : ["real"],
        is_active: targetGuard.canChangeActive ? editIsActive : null,
      });
      setUserFlash(`Đã cập nhật tài khoản '${selectedUser.username}'.`);
      setSelectedUser(null);
      await loadUsers();
    } catch (err) {
      setDetailError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể cập nhật tài khoản."
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const handleResetPassword = async () => {
    if (!selectedUser) return;
    setDetailBusy(true);
    setDetailError(null);
    try {
      const res = await apiClient.adminResetPassword(selectedUser.user_id);
      setTempPasswordBanner({
        username: selectedUser.username,
        password: res.temporary_password,
      });
      setCopiedTempPw(false);
      setSelectedUser(null);
      await loadUsers();
    } catch (err) {
      setDetailError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể đặt lại mật khẩu."
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const handleUnlockUser = async () => {
    if (!selectedUser) return;
    setDetailBusy(true);
    setDetailError(null);
    try {
      await apiClient.adminUnlockUser(selectedUser.user_id);
      setUserFlash(`Đã mở khoá tài khoản '${selectedUser.username}'.`);
      setSelectedUser(null);
      await loadUsers();
    } catch (err) {
      setDetailError(
        err instanceof ApiClientError ? err.detailMessage : "Không thể mở khoá tài khoản."
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const handleRevokeUserSessions = async () => {
    if (!selectedUser) return;
    setDetailBusy(true);
    setDetailError(null);
    try {
      const res = await apiClient.adminRevokeUserSessions(selectedUser.user_id);
      setUserFlash(
        `Đã thu hồi ${res.revoked_count} phiên đang mở của '${selectedUser.username}'.`
      );
      setSelectedUser(null);
    } catch (err) {
      setDetailError(
        err instanceof ApiClientError ? err.detailMessage : "Không thể thu hồi phiên."
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const handleRevokeSingleSession = async (sess: AdminSessionItem) => {
    setRevokingSessionId(sess.session_id);
    setSessionFlash(null);
    try {
      await apiClient.adminRevokeSession(sess.session_id);
      setSessionFlash(`Đã thu hồi phiên #${sess.session_id} (${sess.username}).`);
      await loadSessions();
    } catch (err) {
      setSessionsError(
        err instanceof ApiClientError ? err.detailMessage : "Không thể thu hồi phiên."
      );
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRunSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSeed = Number.parseInt(simSeed, 10);
    const seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? parsedSeed : 42;
    setSimRunning(true);
    setSimError(null);
    setSimResult(null);
    try {
      const res = await apiClient.adminRunSimulation(seed);
      setSimResult(res);
      await loadSimStatus();
    } catch (err) {
      setSimError(
        err instanceof ApiClientError
          ? err.detailMessage
          : "Không thể chạy mô phỏng dữ liệu."
      );
    } finally {
      setSimRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Shield className="h-5 w-5 text-primary" />
            Quản trị Hệ thống & Phân quyền IAM
          </h2>
          <p className="text-sm text-muted-foreground">
            Quản lý tài khoản, phiên đăng nhập, dữ liệu mô phỏng và nhật ký bảo mật
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="users" className="gap-1.5">
            <Users className="h-4 w-4" />
            👥 Người dùng
          </TabsTrigger>
          <TabsTrigger value="sessions" className="gap-1.5">
            <KeyRound className="h-4 w-4" />
            🔐 Phiên đăng nhập
          </TabsTrigger>
          <TabsTrigger value="simulation" className="gap-1.5">
            <Settings2 className="h-4 w-4" />
            ⚙️ Dữ liệu Mô phỏng & Dự báo (synth)
          </TabsTrigger>
          <TabsTrigger value="audit" className="gap-1.5">
            <ScrollText className="h-4 w-4" />
            📜 Nhật ký Truy cập
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: USERS */}
        <TabsContent value="users" className="space-y-4">
          {tempPasswordBanner && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950">
              <div className="space-y-1 text-sm">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Mật khẩu tạm cho tài khoản{" "}
                  <span className="font-mono">{tempPasswordBanner.username}</span> chỉ
                  hiển thị một lần duy nhất
                </div>
                <div className="flex items-center gap-2">
                  <code className="rounded bg-white px-2.5 py-1 font-mono text-sm font-bold tracking-wide text-slate-900 shadow-sm">
                    {tempPasswordBanner.password}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyTempPassword()}
                    className="h-8 gap-1.5 bg-white"
                  >
                    {copiedTempPw ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Đã sao chép
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Sao chép
                      </>
                    )}
                  </Button>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setTempPasswordBanner(null)}
                aria-label="Đóng thông báo mật khẩu tạm"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

          {userFlash && (
            <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              <span>{userFlash}</span>
              <button
                type="button"
                onClick={() => setUserFlash(null)}
                className="text-emerald-700 hover:text-emerald-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Danh sách Tài khoản</CardTitle>
                  <CardDescription>
                    Tìm kiếm, lọc và quản lý quyền truy cập của người dùng
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    setCreateError(null);
                    setCreateOpen(true);
                  }}
                  className="gap-1.5"
                >
                  <Plus className="h-4 w-4" />+ Tạo tài khoản
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                <Input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Tìm theo tên hoặc username..."
                />
                <Select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                >
                  <option value="all">Tất cả vai trò</option>
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS_VI[r] ?? r}
                    </option>
                  ))}
                </Select>
                <Select
                  value={activeFilter}
                  onChange={(e) =>
                    setActiveFilter(e.target.value as "all" | "active" | "inactive")
                  }
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="active">Đang hoạt động</option>
                  <option value="inactive">Đã vô hiệu</option>
                </Select>
              </div>

              {usersError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  {usersError}
                </div>
              )}

              <div className="rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Username</TableHead>
                      <TableHead>Họ tên</TableHead>
                      <TableHead>Vai trò</TableHead>
                      <TableHead>Nguồn dữ liệu</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead>Đăng nhập gần nhất</TableHead>
                      <TableHead className="text-right">Thao tác</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {usersLoading ? (
                      <TableRow>
                        <TableCell
                          colSpan={7}
                          className="py-8 text-center text-muted-foreground"
                        >
                          Đang tải danh sách tài khoản...
                        </TableCell>
                      </TableRow>
                    ) : users.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={7}
                          className="py-8 text-center text-muted-foreground"
                        >
                          Không tìm thấy tài khoản nào phù hợp.
                        </TableCell>
                      </TableRow>
                    ) : (
                      users.map((u) => {
                        const status = getAdminUserStatus(u);
                        return (
                          <TableRow key={u.user_id}>
                            <TableCell className="font-mono text-xs font-medium">
                              {u.username}
                            </TableCell>
                            <TableCell className="font-medium">
                              {u.display_name}
                            </TableCell>
                            <TableCell>{ROLE_LABELS_VI[u.role] ?? u.role}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {formatAllowedProfiles(u.allowed_profiles)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={status.variant}>{status.label}</Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                              {formatViDateTime(u.last_login_at)}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openUserDetail(u)}
                              >
                                Chi tiết / Thao tác
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: SESSIONS */}
        <TabsContent value="sessions" className="space-y-4">
          {sessionFlash && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              {sessionFlash}
            </div>
          )}

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Phiên đăng nhập</CardTitle>
                  <CardDescription>
                    Theo dõi và thu hồi các phiên làm việc đang mở trên hệ thống
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void loadSessions()}
                  disabled={sessionsLoading}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Làm mới
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Input
                  value={sessionSearch}
                  onChange={(e) => setSessionSearch(e.target.value)}
                  placeholder="Tìm theo username, họ tên hoặc IP..."
                  className="max-w-sm"
                />
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={activeOnlySessions}
                    onChange={(e) => setActiveOnlySessions(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  Chỉ hiển thị phiên còn hiệu lực ({filteredSessions.length})
                </label>
              </div>

              {sessionsError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  {sessionsError}
                </div>
              )}

              <div className="rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Người dùng</TableHead>
                      <TableHead>Vai trò</TableHead>
                      <TableHead>IP</TableHead>
                      <TableHead>Đăng nhập</TableHead>
                      <TableHead>Hoạt động cuối</TableHead>
                      <TableHead>Hết hạn</TableHead>
                      <TableHead className="text-right">Thao tác</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sessionsLoading ? (
                      <TableRow>
                        <TableCell
                          colSpan={8}
                          className="py-8 text-center text-muted-foreground"
                        >
                          Đang tải danh sách phiên...
                        </TableCell>
                      </TableRow>
                    ) : filteredSessions.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={8}
                          className="py-8 text-center text-muted-foreground"
                        >
                          Không có phiên đăng nhập nào phù hợp.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredSessions.map((sess) => (
                        <TableRow key={sess.session_id}>
                          <TableCell className="font-mono text-xs tabular-nums">
                            #{sess.session_id}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{sess.display_name}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {sess.username}
                            </div>
                          </TableCell>
                          <TableCell>{ROLE_LABELS_VI[sess.role] ?? sess.role}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {sess.client_ip ?? "—"}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                            {formatViDateTime(sess.created_at)}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                            {formatViDateTime(sess.last_seen_at)}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                            {formatViDateTime(sess.expires_at)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={revokingSessionId === sess.session_id}
                              onClick={() => void handleRevokeSingleSession(sess)}
                            >
                              {revokingSessionId === sess.session_id
                                ? "Đang thu hồi..."
                                : "Thu hồi"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: SIMULATION (synth) */}
        <TabsContent value="simulation" className="space-y-4">
          {simResult && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <div className="font-semibold">
                ✅ Chạy cập nhật dữ liệu mô phỏng thành công
              </div>
              <p className="mt-1">
                {simResult.message} · Số bảng: <strong>{simResult.tables_generated}</strong>{" "}
                · Thời gian:{" "}
                <strong className="font-mono tabular-nums">
                  {simResult.duration_ms} ms
                </strong>{" "}
                · Lúc {formatViDateTime(simResult.run_at)}
              </p>
            </div>
          )}

          {simError && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
              {simError}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Lần chạy gần nhất</CardDescription>
                <CardTitle className="font-mono text-lg tabular-nums">
                  {simLoading
                    ? "Đang tải..."
                    : formatViDateTime(simStatus?.last_run_at)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Trạng thái</CardDescription>
                <CardTitle className="text-lg uppercase">
                  {simLoading ? "—" : (simStatus?.last_status ?? "Chưa chạy")}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Checksum EV-03</CardDescription>
                <CardTitle className="text-lg">
                  {simLoading
                    ? "—"
                    : simStatus?.checksum_file_exists
                      ? "Hợp lệ (Có)"
                      : "Chưa có"}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Chạy cập nhật dữ liệu mô phỏng tháng (synth)
              </CardTitle>
              <CardDescription>
                {simStatus?.last_message ??
                  "Chưa có nhật ký chạy mô phỏng tháng gần đây."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleRunSimulation}
                className="flex flex-wrap items-end gap-3"
              >
                <div className="w-40 space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Seed tái lập
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={999999}
                    value={simSeed}
                    onChange={(e) => setSimSeed(e.target.value)}
                    disabled={simRunning}
                  />
                </div>
                <Button type="submit" disabled={simRunning} className="gap-1.5">
                  <Play className="h-4 w-4" />
                  {simRunning
                    ? "Đang chạy mô phỏng..."
                    : "Chạy cập nhật dữ liệu mô phỏng tháng"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: AUDIT LOGS */}
        <TabsContent value="audit" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">
                    Nhật ký Truy cập & Quản trị (auth_audit_log)
                  </CardTitle>
                  <CardDescription>
                    Tra cứu lịch sử đăng nhập, thay đổi quyền và tác vụ quản trị
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void loadAuditEvents()}
                  disabled={auditLoading}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Làm mới
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <Input
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Tìm theo username, user_id, IP hoặc chi tiết..."
                />
                <Select
                  value={auditEventType}
                  onChange={(e) => setAuditEventType(e.target.value)}
                >
                  <option value="all">Tất cả loại sự kiện</option>
                  {AUTH_EVENT_TYPES.map((evType) => (
                    <option key={evType} value={evType}>
                      {evType}
                    </option>
                  ))}
                </Select>
              </div>

              {auditError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  {auditError}
                </div>
              )}

              <div className="rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Thời gian</TableHead>
                      <TableHead>Sự kiện</TableHead>
                      <TableHead>User ID</TableHead>
                      <TableHead>Username thử</TableHead>
                      <TableHead>Người thực hiện</TableHead>
                      <TableHead>IP</TableHead>
                      <TableHead>Chi tiết</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {auditLoading ? (
                      <TableRow>
                        <TableCell
                          colSpan={7}
                          className="py-8 text-center text-muted-foreground"
                        >
                          Đang tải nhật ký truy cập...
                        </TableCell>
                      </TableRow>
                    ) : filteredAuditEvents.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={7}
                          className="py-8 text-center text-muted-foreground"
                        >
                          Chưa có sự kiện nào phù hợp.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredAuditEvents.map((ev) => (
                        <TableRow key={ev.id}>
                          <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                            {formatViDateTime(ev.created_at)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {ev.event_type}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {ev.user_id ?? "—"}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {ev.username_attempted ?? "—"}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {ev.actor_user_id ?? "—"}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {ev.client_ip ?? "—"}
                          </TableCell>
                          <TableCell className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                            {formatAuthEventDetail(ev.detail)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create User Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent onClose={() => setCreateOpen(false)}>
          <DialogHeader>
            <DialogTitle>Tạo tài khoản mới</DialogTitle>
            <DialogDescription>
              Hệ thống sẽ sinh mật khẩu tạm một lần cho người dùng đăng nhập lần đầu.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateUser} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Tên đăng nhập *
                </label>
                <Input
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="vd: nvb.ktt"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Họ và tên *
                </label>
                <Input
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="vd: Nguyễn Văn B"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Email
                </label>
                <Input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="nvb@gominhlong.vn"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Vai trò *
                </label>
                <Select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS_VI[r] ?? r}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Nguồn dữ liệu được phép
              </label>
              <div className="flex gap-4 pt-1">
                {PROFILE_OPTIONS.map((p) => (
                  <label key={p} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={newProfiles.includes(p)}
                      onChange={() => toggleProfile(newProfiles, setNewProfiles, p)}
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                    {p === "real" ? "Thực tế (real)" : "Mô phỏng (synth)"}
                  </label>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 pt-1 text-sm">
              <input
                type="checkbox"
                checked={newMustChangePw}
                onChange={(e) => setNewMustChangePw(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Bắt buộc đổi mật khẩu ở lần đăng nhập đầu
            </label>

            {createError && (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {createError}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Huỷ
              </Button>
              <Button type="submit" disabled={createBusy}>
                {createBusy ? "Đang tạo..." : "Tạo tài khoản"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* User Detail / Edit Dialog */}
      <Dialog
        open={Boolean(selectedUser)}
        onOpenChange={(open) => {
          if (!open) setSelectedUser(null);
        }}
      >
        <DialogContent className="max-w-xl" onClose={() => setSelectedUser(null)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-primary" />
              Chi tiết & Thao tác: {selectedUser?.username}
            </DialogTitle>
            <DialogDescription>
              Cập nhật thông tin phân quyền hoặc thực hiện thao tác bảo mật tài khoản.
            </DialogDescription>
          </DialogHeader>

          {selectedUser && (
            <form onSubmit={handleSaveUser} className="mt-4 space-y-4">
              {targetGuard.isSelf && (
                <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Bạn đang xem tài khoản của chính mình. Để tránh tự khoá quyền quản
                    trị, hệ thống khoá thay đổi Vai trò và Trạng thái hoạt động.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Họ và tên
                  </label>
                  <Input
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Email
                  </label>
                  <Input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Vai trò
                  </label>
                  <Select
                    value={editRole}
                    disabled={!targetGuard.canChangeRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS_VI[r] ?? r}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Nguồn dữ liệu được phép
                  </label>
                  <div className="flex gap-4 pt-2">
                    {PROFILE_OPTIONS.map((p) => (
                      <label key={p} className="flex items-center gap-1.5 text-sm">
                        <input
                          type="checkbox"
                          checked={editProfiles.includes(p)}
                          onChange={() =>
                            toggleProfile(editProfiles, setEditProfiles, p)
                          }
                          className="h-4 w-4 rounded border-input accent-primary"
                        />
                        {p === "real" ? "Thực tế" : "Mô phỏng"}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  disabled={!targetGuard.canChangeActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                Tài khoản đang hoạt động
              </label>

              {detailError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {detailError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={detailBusy}
                    onClick={() => void handleResetPassword()}
                    className="gap-1.5"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Đặt lại mật khẩu
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={detailBusy}
                    onClick={() => void handleUnlockUser()}
                    className="gap-1.5"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    Mở khoá
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={detailBusy}
                    onClick={() => void handleRevokeUserSessions()}
                    className="gap-1.5 text-rose-700 hover:text-rose-800"
                  >
                    Thu hồi phiên
                  </Button>
                </div>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setSelectedUser(null)}
                  >
                    Đóng
                  </Button>
                  <Button type="submit" disabled={detailBusy}>
                    {detailBusy ? "Đang lưu..." : "Lưu thay đổi"}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
