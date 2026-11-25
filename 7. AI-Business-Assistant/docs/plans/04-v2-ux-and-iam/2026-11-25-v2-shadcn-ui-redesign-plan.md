# Gỗ Minh Long v2 `shadcn/ui` & `v0` Web Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a modern, maintainable `React + Vite + TypeScript + Tailwind CSS + shadcn/ui` web frontend in `v2/web/` (on branch `feat/v2-shadcn-ui`) with full feature parity across Login, the 5 Executive AI screens, and the 4-tab Admin Panel, backed by the existing FastAPI `/v1/*` API.

**Architecture:** `v2/web/` is a standalone TypeScript SPA using Vite, Tailwind CSS, `shadcn/ui` primitives, Lucide icons, and Recharts. In development, Vite proxies `/v1/*` requests to `http://127.0.0.1:8000`; in production/preview, `v2/app/api/main.py` enables CORS for local dev origins and optionally mounts `v2/web/dist` if built. Existing `v2/app/ui/` (Streamlit) remains untouched so all 306 existing Python tests continue passing.

**Tech Stack:** React 18/19, Vite, TypeScript, Tailwind CSS, `shadcn/ui` components (`lucide-react`, `recharts`, `clsx`, `tailwind-merge`), Vitest (frontend unit tests), FastAPI (`CORSMiddleware` + optional SPA static mount).

**Spec:** `docs/plans/04-v2-ux-and-iam/2026-11-25-v2-shadcn-ui-redesign-design.md`

## Global Constraints

- Do NOT modify or delete `v2/app/ui/**` (existing Streamlit files) so that all 306 existing `pytest -q` tests remain green.
- On Windows PowerShell where `npm.ps1` execution policy may be restricted, invoke `npm.cmd` / `npx.cmd` in shell commands.
- Strict Admin vs. Business separation: `quan_tri_he_thong` sees ONLY the 4-tab Admin Panel (`/admin`) and 0 AI business screens; business roles (`ceo`, `ke_toan_truong`, `quan_ly_kho`) see ONLY the 5 business screens and cannot access `/admin`.
- Never trust or accept a `?role=` URL parameter to override user role; role and `allowed_profiles` always come from `GET /v1/auth/me`.
- Do NOT render any persistent yellow `"DỮ LIỆU MÔ PHỎNG"` warning banner on business screens; data source is cleanly indicated by the Header badge and Sidebar profile selector.

## Review Focus

1. **Mid-session `401` expiry:** If any `/v1/*` call returns HTTP `401`, the frontend must clear stored session credentials and redirect to `/login` with a Vietnamese session-expired banner (`"Phiên đăng nhập đã hết hạn hoặc đã bị thu hồi. Vui lòng đăng nhập lại."`).
2. **Transient `500`/`503` on F5 reload (`GET /v1/auth/me`):** Must NOT wipe the user's saved session token/cookie on `5xx` or network timeout; show a retryable connection error state instead.
3. **Forced password change gate (`must_change_password === true`):** Users with `must_change_password` cannot navigate to `/overview`, `/chat`, or `/admin` until `POST /v1/auth/change-password` succeeds.
4. **Single-profile user (`allowed_profiles: ["real"]`):** The data source switcher must lock to `"Thực tế"` and disable switching to `"synth"`.
5. **Vietnamese number & currency formatting:** Null, `NaN`, or `undefined` KPI values must render `"—"` cleanly without throwing runtime errors or displaying `"NaN Tỷ"`.

---

### Task 1: FastAPI CORS & Optional SPA Mount + Vite `shadcn/ui` Project Scaffolding (`v2/web/`)

**Files:**
- Modify: `v2/app/api/main.py`
- Test (Python): `v2/tests/unit/test_api_core_and_resources_t5.py`
- Create: `v2/web/package.json`
- Create: `v2/web/tsconfig.json`
- Create: `v2/web/vite.config.ts`
- Create: `v2/web/index.html`
- Create: `v2/web/src/index.css`
- Create: `v2/web/src/lib/utils.ts`
- Create: `v2/web/src/lib/types.ts`
- Create: `v2/web/src/lib/api.ts`
- Test (Frontend): `v2/web/src/lib/__tests__/utils_and_api.test.ts`

**Interfaces:**
- Produces:
  - FastAPI `CORSMiddleware` allowing `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:3000`, `http://127.0.0.1:3000`.
  - `v2/web/src/lib/utils.ts`: `cn(...inputs)`, `formatVnd(val: number | null | undefined): string`, `formatPct(val: number | null | undefined): string`, `formatViDateTime(iso: string | null | undefined): string`, `ROLE_LABELS_VI: Record<string, string>`.
  - `v2/web/src/lib/api.ts`: `ApiClientError(status, errorCode, detailMessage)`, `apiClient` with typed methods for `/v1/auth/*`, `/v1/admin/*`, `/v1/overview`, `/v1/alerts/*`, `/v1/chat`, `/v1/actions/*`, `/v1/history`, `/v1/pins/*`, `/v1/feedback`, `/v1/kpi/*` and global `onUnauthorized` callback hook.

- [ ] **Step 1: Write failing Python CORS test & Frontend unit tests for Vietnamese formatters and 401 handling**
  - Add a test in `v2/tests/unit/test_api_core_and_resources_t5.py` verifying `OPTIONS /v1/health` with `Origin: http://localhost:5173` returns `access-control-allow-origin: http://localhost:5173`.
  - Create `v2/web/src/lib/__tests__/utils_and_api.test.ts` testing `formatVnd(42850000000) -> "42,85 Tỷ ₫"`, `formatVnd(null) -> "—"`, and `apiClient` triggering `onUnauthorized` only on HTTP `401` (not on `503`).
- [ ] **Step 2: Run tests to verify failure**
  - Run: `pytest -q v2/tests/unit/test_api_core_and_resources_t5.py`
- [ ] **Step 3: Implement FastAPI CORS + scaffold `v2/web/` (`package.json`, `vite.config.ts`, `utils.ts`, `types.ts`, `api.ts`)**
  - Install dependencies via `npm.cmd install` in `v2/web/`.
- [ ] **Step 4: Verify tests pass**
  - Run: `pytest -q v2/tests/unit/test_api_core_and_resources_t5.py` and `npm.cmd --prefix v2/web run test -- --run`
- [ ] **Step 5: Commit**
  - `git commit -m "feat(v2-web): scaffold Vite + Tailwind + shadcn/ui project, typed API client, and FastAPI CORS"`

---

### Task 2: `shadcn/ui` Core Primitives, `AuthContext`, Login Gate, Forced Password Change & `AppShell`

**Files:**
- Create: `v2/web/src/components/ui/button.tsx`
- Create: `v2/web/src/components/ui/card.tsx`
- Create: `v2/web/src/components/ui/badge.tsx`
- Create: `v2/web/src/components/ui/input.tsx`
- Create: `v2/web/src/components/ui/dialog.tsx`
- Create: `v2/web/src/components/ui/tabs.tsx`
- Create: `v2/web/src/context/AuthContext.tsx`
- Create: `v2/web/src/components/layout/AppShell.tsx`
- Create: `v2/web/src/pages/LoginPage.tsx`
- Create: `v2/web/src/App.tsx`
- Create: `v2/web/src/main.tsx`
- Test: `v2/web/src/context/__tests__/auth_routing.test.ts`

**Interfaces:**
- Consumes: `v2/web/src/lib/api.ts`, `v2/web/src/lib/utils.ts`, `v2/web/src/lib/types.ts`
- Produces:
  - `useAuth()` hook providing `{ user, token, activeProfile, setActiveProfile, login, logout, refreshMe, transientError, flashError }`.
  - Cookie + `localStorage` persistence (`gml_session`, 12h max-age, `SameSite=Lax`) that survives F5 reload, preserves token on `503` transient errors, and clears token + flashes message on `401`.
  - Role-locked `AppShell` sidebar (`quan_tri_he_thong` routed exclusively to `/admin`; business roles routed to `/overview`, `/alerts`, `/chat`, `/actions`, `/history`; `?role=` query param ignored).
  - Forced password change view when `user.must_change_password === true` or user opens "Đổi mật khẩu".

- [ ] **Step 1: Write unit tests for `AuthContext` state machine & role routing helper**
  - Test F5 session restore on `200`, cookie preservation on `503`, token clear on `401`, forced password gate when `must_change_password=true`, and strict separation between `quan_tri_he_thong` (`/admin` only) vs business roles.
- [ ] **Step 2: Run test to verify failure**
  - Run: `npm.cmd --prefix v2/web run test -- --run`
- [ ] **Step 3: Implement `shadcn/ui` primitives, `AuthContext.tsx`, `LoginPage.tsx`, `AppShell.tsx`, and `App.tsx`**
- [ ] **Step 4: Run tests & TypeScript check**
  - Run: `npm.cmd --prefix v2/web run test -- --run` and `npm.cmd --prefix v2/web run build`
- [ ] **Step 5: Commit**
  - `git commit -m "feat(v2-web): add shadcn/ui primitives, AuthContext, Login/Password gate, and role-locked AppShell"`

---

### Task 3: Executive Overview (`/overview`), Alert Center (`/alerts`), Action Plan (`/actions`) & History (`/history`)

**Files:**
- Create: `v2/web/src/components/layout/KpiChart.tsx`
- Create: `v2/web/src/pages/OverviewPage.tsx`
- Create: `v2/web/src/pages/AlertsPage.tsx`
- Create: `v2/web/src/pages/ActionsPage.tsx`
- Create: `v2/web/src/pages/HistoryPage.tsx`
- Modify: `v2/web/src/App.tsx`
- Test: `v2/web/src/pages/__tests__/business_pages.test.ts`

**Interfaces:**
- Consumes: `useAuth()`, `apiClient.getOverview`, `apiClient.addPin`, `apiClient.removePin`, `apiClient.listAlerts`, `apiClient.ackAlert`, `apiClient.listActions`, `apiClient.createAction`, `apiClient.updateAction`, `apiClient.getHistory`, `apiClient.clearHistory`.
- Produces:
  - `OverviewPage`: Health summary ribbon, Morning Briefing card, Bento KPI grid with Recharts sparklines/bars, pin/unpin toggle, and Quick Ask jump to `/chat?kpi=<key>`.
  - `AlertsPage`: Master-Detail split view with severity/ack filter, 3 metric cards, evidence time-series chart, `✓ Đã xem` action, and `+ Tạo hành động` modal.
  - `ActionsPage`: Filterable `shadcn/ui` DataTable + create/update status Dialog.
  - `HistoryPage`: Searchable query timeline + one-click re-ask in `/chat` + clear history confirmation.

- [ ] **Step 1: Write unit tests for Overview KPI card data mapping, Alert filter/evidence normalization, and Action status helpers**
- [ ] **Step 2: Run tests to verify failure**
  - Run: `npm.cmd --prefix v2/web run test -- --run`
- [ ] **Step 3: Implement `KpiChart.tsx`, `OverviewPage.tsx`, `AlertsPage.tsx`, `ActionsPage.tsx`, and `HistoryPage.tsx`**
- [ ] **Step 4: Run tests & production build check**
  - Run: `npm.cmd --prefix v2/web run test -- --run` and `npm.cmd --prefix v2/web run build`
- [ ] **Step 5: Commit**
  - `git commit -m "feat(v2-web): implement Overview Bento dashboard, Alert Center, Action Plan, and History pages"`

---

### Task 4: Executive AI Chat (`/chat`) & 4-Tab Admin Panel (`/admin`)

**Files:**
- Create: `v2/web/src/pages/ChatPage.tsx`
- Create: `v2/web/src/pages/AdminPage.tsx`
- Modify: `v2/web/src/App.tsx`
- Test: `v2/web/src/pages/__tests__/chat_and_admin.test.ts`

**Interfaces:**
- Consumes: `apiClient.chat`, `apiClient.submitFeedback`, `apiClient.getKpi`, `apiClient.adminListUsers`, `apiClient.adminCreateUser`, `apiClient.adminUpdateUser`, `apiClient.adminResetPassword`, `apiClient.adminListSessions`, `apiClient.adminRevokeSession`, `apiClient.adminGetSimulationStatus`, `apiClient.adminRunSimulation`, `apiClient.adminListAuditLogs`.
- Produces:
  - `ChatPage`: `v0.app`-inspired executive chat canvas with role-based Quick Ask chips, URL context prefill (`?kpi=`, `?dashboard=`), inline chart/table rendering, collapsible SQL & RAG citations drawer, 👍/👎 feedback, 📌 Pin KPI, and 🎯 Create Action modal.
  - `AdminPage`: 4-Tab `shadcn/ui` Admin workspace (`👥 Người dùng` with one-time temp password copy banner & self-lockout guard, `🔐 Phiên đăng nhập`, `⚙️ Dữ liệu Mô phỏng & Dự báo synth` with status refresh after run, `📜 Nhật ký Truy cập`).

- [ ] **Step 1: Write unit tests for Chat response block parser & Admin user status/self-guard helpers**
- [ ] **Step 2: Run tests to verify failure**
  - Run: `npm.cmd --prefix v2/web run test -- --run`
- [ ] **Step 3: Implement `ChatPage.tsx` and `AdminPage.tsx` and wire into `App.tsx`**
- [ ] **Step 4: Run frontend unit tests, `vite build`, and full backend `pytest -q` verification**
  - Run: `npm.cmd --prefix v2/web run test -- --run && npm.cmd --prefix v2/web run build`
  - Run: `pytest -q` in `v2/`
- [ ] **Step 5: Commit**
  - `git commit -m "feat(v2-web): implement v0-style AI Chat page and 4-tab IAM/Simulation Admin Panel"`
