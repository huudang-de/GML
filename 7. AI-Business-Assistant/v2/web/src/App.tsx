import React from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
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
  AuthProvider,
  getDefaultRouteForUser,
  resolveRouteAccess,
  useAuth,
} from "@/context/AuthContext";
import { ChangePasswordPage, LoginPage } from "@/pages/LoginPage";
import { OverviewPage } from "@/pages/OverviewPage";
import { AlertsPage } from "@/pages/AlertsPage";
import { ActionsPage } from "@/pages/ActionsPage";
import { HistoryPage } from "@/pages/HistoryPage";

function PlaceholderPage({
  title,
  description,
  route,
}: {
  title: string;
  description: string;
  route: string;
}) {
  const { user, activeProfile } = useAuth();
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{title}</CardTitle>
          <Badge variant="outline">{route}</Badge>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        Tài khoản: <span className="font-medium text-foreground">{user?.display_name}</span>{" "}
        · Nguồn dữ liệu:{" "}
        <span className="font-medium text-foreground">{activeProfile}</span>
      </CardContent>
    </Card>
  );
}

function GuardedRoute({ children }: { children: React.ReactNode }) {
  const { user, token, isLoading, transientError, refreshMe } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-muted-foreground">
        Đang khôi phục phiên làm việc...
      </div>
    );
  }

  if (!user && token && transientError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Lỗi kết nối máy chủ</CardTitle>
            <CardDescription>{transientError}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              onClick={() => void refreshMe()}
              className="w-full gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              Thử lại
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const access = resolveRouteAccess(user, location.pathname);
  if (!access.allowed && access.redirectTo) {
    return <Navigate to={access.redirectTo} replace />;
  }

  return <>{children}</>;
}

function FallbackRedirect() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-muted-foreground">
        Đang tải...
      </div>
    );
  }
  return <Navigate to={getDefaultRouteForUser(user)} replace />;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <GuardedRoute>
                <LoginPage />
              </GuardedRoute>
            }
          />
          <Route
            path="/change-password"
            element={
              <GuardedRoute>
                <ChangePasswordPage />
              </GuardedRoute>
            }
          />

          <Route
            element={
              <GuardedRoute>
                <AppShell />
              </GuardedRoute>
            }
          >
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/alerts" element={<AlertsPage />} />
            <Route
              path="/chat"
              element={
                <PlaceholderPage
                  title="Chat AI & Phân tích"
                  description="Hội thoại phân tích dữ liệu doanh nghiệp (Task 4)."
                  route="/chat"
                />
              }
            />
            <Route path="/actions" element={<ActionsPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route
              path="/admin"
              element={
                <PlaceholderPage
                  title="Quản trị Hệ thống"
                  description="Quản lý người dùng, phiên đăng nhập, mô phỏng và nhật ký (Task 4)."
                  route="/admin"
                />
              }
            />
          </Route>

          <Route path="*" element={<FallbackRedirect />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
