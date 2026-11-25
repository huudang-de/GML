import React, { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Bell,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Database,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  RefreshCw,
  Shield,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { isAdminRole, useAuth } from "@/context/AuthContext";
import type { DataProfile } from "@/lib/types";
import { cn, ROLE_LABELS_VI } from "@/lib/utils";

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const BUSINESS_NAV_ITEMS: NavItem[] = [
  { to: "/overview", label: "Tổng quan", icon: LayoutDashboard },
  { to: "/alerts", label: "Cảnh báo", icon: Bell },
  { to: "/chat", label: "Chat AI", icon: MessageSquare },
  { to: "/actions", label: "Hành động", icon: CheckSquare },
  { to: "/history", label: "Lịch sử", icon: History },
];

const ADMIN_NAV_ITEMS: NavItem[] = [
  { to: "/admin", label: "Quản trị Hệ thống", icon: Shield },
];

const PAGE_TITLES: Record<string, string> = {
  "/overview": "Tổng quan Điều hành",
  "/alerts": "Trung tâm Cảnh báo",
  "/chat": "Chat AI & Phân tích",
  "/actions": "Kế hoạch Hành động",
  "/history": "Lịch sử Truy vấn",
  "/admin": "Quản trị Hệ thống (IAM & Mô phỏng)",
};

export function AppShell() {
  const {
    user,
    activeProfile,
    setActiveProfile,
    logout,
    transientError,
    refreshMe,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);

  if (!user) return null;

  const admin = isAdminRole(user.role);
  const navItems = admin ? ADMIN_NAV_ITEMS : BUSINESS_NAV_ITEMS;
  const currentTitle = PAGE_TITLES[location.pathname] ?? "Gỗ Minh Long AI";
  const allowedProfiles = user.allowed_profiles ?? ["real"];
  const profileLocked = allowedProfiles.length <= 1;
  const roleLabel = ROLE_LABELS_VI[user.role] ?? user.role;

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Sidebar */}
      <aside
        className={cn(
          "flex flex-col border-r border-border bg-card transition-all duration-200",
          collapsed ? "w-16" : "w-64"
        )}
      >
        {/* Brand bar */}
        <div className="flex h-14 items-center justify-between border-b border-border px-3">
          {!collapsed && (
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
                ML
              </div>
              <div className="truncate">
                <div className="truncate text-sm font-semibold text-secondary">
                  Gỗ Minh Long
                </div>
                <div className="truncate text-[11px] text-muted-foreground">
                  AI Assistant v2
                </div>
              </div>
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
            className="h-8 w-8 shrink-0"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </Button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 p-2" aria-label="Điều hướng chính">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    collapsed && "justify-center px-2"
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="border-t border-border p-3">
          {!collapsed && (
            <div className="mb-2.5 space-y-0.5">
              <div className="truncate text-sm font-medium text-foreground">
                {user.display_name}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {roleLabel}
              </div>
            </div>
          )}
          <div className={cn("flex gap-1.5", collapsed ? "flex-col items-center" : "")}>
            <Button
              type="button"
              variant="outline"
              size={collapsed ? "icon" : "sm"}
              className={collapsed ? "h-8 w-8" : "flex-1 justify-start gap-1.5"}
              onClick={() => navigate("/change-password")}
              title="Đổi mật khẩu"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              {!collapsed && <span>Đổi MK</span>}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size={collapsed ? "icon" : "sm"}
              className={
                collapsed
                  ? "h-8 w-8 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  : "gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              }
              onClick={() => void logout()}
              title="Đăng xuất"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              {!collapsed && <span>Thoát</span>}
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex h-14 items-center justify-between gap-4 border-b border-border bg-card px-6">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-medium text-muted-foreground">Gỗ Minh Long</span>
            <span className="text-muted-foreground">/</span>
            <span className="font-semibold text-foreground">{currentTitle}</span>
          </div>

          <div className="flex items-center gap-3">
            {!admin && (
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-muted-foreground" />
                <Select
                  aria-label="Nguồn dữ liệu"
                  value={activeProfile}
                  disabled={profileLocked}
                  onChange={(e) => setActiveProfile(e.target.value as DataProfile)}
                  className="h-8 w-44 text-xs"
                >
                  {allowedProfiles.includes("real") && (
                    <option value="real">Dữ liệu Thực tế</option>
                  )}
                  {allowedProfiles.includes("synth") && (
                    <option value="synth">Dữ liệu Mô phỏng</option>
                  )}
                </Select>
              </div>
            )}

            <Badge variant={admin ? "secondary" : "outline"}>{roleLabel}</Badge>
          </div>
        </header>

        {/* Transient error banner (e.g. 503 during background refresh) */}
        {transientError && (
          <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-6 py-2 text-sm text-amber-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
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
              Thử lại
            </Button>
          </div>
        )}

        {/* Page Content */}
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
