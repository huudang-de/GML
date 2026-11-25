import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, KeyRound, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  getDefaultRouteForUser,
  useAuth,
  validateNistPassword,
} from "@/context/AuthContext";
import { ApiClientError, apiClient } from "@/lib/api";

function BrandHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="mb-6 flex flex-col items-center text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-lg font-bold text-primary-foreground shadow-sm">
        ML
      </div>
      <h1 className="text-xl font-bold tracking-tight text-secondary">
        Gỗ Minh Long AI Assistant
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const { login, flashError, transientError, refreshMe, clearFlashError } = useAuth();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearFlashError();

    if (!username.trim() || !password) {
      setError("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
      return;
    }

    setSubmitting(true);
    try {
      const loggedInUser = await login(username.trim(), password);
      navigate(getDefaultRouteForUser(loggedInUser), { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.detailMessage);
      } else {
        setError("Không thể kết nối đến máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md">
        <BrandHeader subtitle="Trợ lý Điều hành & Phân tích Dữ liệu Doanh nghiệp" />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" />
              Đăng nhập hệ thống
            </CardTitle>
            <CardDescription>
              Sử dụng tài khoản nội bộ Gỗ Minh Long để tiếp tục
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {flashError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{flashError}</span>
              </div>
            )}

            {transientError && (
              <div
                role="alert"
                className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{transientError}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void refreshMe()}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Thử lại khôi phục phiên
                </Button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-username"
                  className="text-sm font-medium text-foreground"
                >
                  Tên đăng nhập
                </label>
                <Input
                  id="login-username"
                  autoComplete="username"
                  placeholder="vd: ceo, ke_toan, admin"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="text-sm font-medium text-foreground"
                >
                  Mật khẩu
                </label>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Đang xác thực..." : "Đăng nhập"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function ChangePasswordPage() {
  const navigate = useNavigate();
  const { user, refreshMe, logout } = useAuth();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isForced = Boolean(user?.must_change_password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword) {
      setError("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }

    const nistError = validateNistPassword(newPassword);
    if (nistError) {
      setError(nistError);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Xác nhận mật khẩu mới không khớp.");
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      await refreshMe();
      const target = user
        ? getDefaultRouteForUser({ ...user, must_change_password: false })
        : "/overview";
      navigate(target, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.detailMessage);
      } else {
        setError("Không thể đổi mật khẩu. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md">
        <BrandHeader
          subtitle={
            isForced
              ? "Yêu cầu đổi mật khẩu lần đầu trước khi sử dụng hệ thống"
              : "Cập nhật mật khẩu tài khoản của bạn"
          }
        />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" />
              Đổi mật khẩu
            </CardTitle>
            <CardDescription>
              Quy tắc bảo mật NIST 800-63B: 10–128 ký tự, có chữ và số.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isForced && (
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Tài khoản đang sử dụng mật khẩu tạm. Vui lòng đặt mật khẩu mới để
                  tiếp tục.
                </span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="cp-current"
                  className="text-sm font-medium text-foreground"
                >
                  Mật khẩu hiện tại
                </label>
                <Input
                  id="cp-current"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="cp-new" className="text-sm font-medium text-foreground">
                  Mật khẩu mới
                </label>
                <Input
                  id="cp-new"
                  type="password"
                  autoComplete="new-password"
                  placeholder="10–128 ký tự, có chữ và số"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cp-confirm"
                  className="text-sm font-medium text-foreground"
                >
                  Xác nhận mật khẩu mới
                </label>
                <Input
                  id="cp-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
              </Button>
            </form>

            <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
              {!isForced ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate(getDefaultRouteForUser(user))}
                >
                  Quay lại trang chính
                </Button>
              ) : (
                <span />
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void logout()}
              >
                Đăng xuất
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
