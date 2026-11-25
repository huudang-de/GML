# Gỗ Minh Long AI Business Assistant v2 — `shadcn/ui` & `v0` UI/UX Redesign Specification

- **Ngày:** 2026-11-25
- **Nhánh phát triển:** `feat/v2-shadcn-ui` (Worktree độc lập: `.worktrees/v2-shadcn-ui`)
- **Mục tiêu:** Thay thế giao diện Streamlit cũ kỹ bằng ứng dụng web **React + Vite + TypeScript + Tailwind CSS + `shadcn/ui`** hiện đại trong `v2/web/`, lấy cảm hứng từ hệ sinh thái [ui.shadcn.com](https://ui.shadcn.com/docs/installation) và [v0.app](https://v0.app/), dễ bảo trì, dễ mở rộng và kết nối 100% với hệ thống REST API FastAPI hiện có (`v2/app/api/`).

---

## 1. Bối cảnh & Lý do Thiết kế lại (Intent & Why)

1. **Vấn đề của Streamlit hiện tại (`v2/app/ui/`):**
   - Mỗi lần người dùng bấm nút, chuyển tab hoặc chọn bộ lọc, Streamlit chạy lại toàn bộ script Python từ đầu đến cuối, gây trễ và nháy trang.
   - Bố cục bị bó buộc vào hệ thống widget của Streamlit; việc ép CSS qua `st.markdown(..., unsafe_allow_html=True)` khó bảo trì và dễ vỡ khi nâng cấp.
   - Các thao tác quản trị (DataTable lọc tức thì, Modal sửa user, Drawer xem SQL/Citation, biểu đồ tương tác) kém mượt so với tiêu chuẩn web doanh nghiệp.
2. **Tại sao chọn `React + Vite + TypeScript + Tailwind CSS + shadcn/ui` (`v2/web/`):**
   - **Dễ build:** Khởi tạo chuẩn theo `ui.shadcn.com/docs/installation/vite`, cài đặt component bằng CLI hoặc dán trực tiếp block từ `v0.app`.
   - **Dễ bảo trì:** Tách bạch hoàn toàn: Backend FastAPI (`/v1/*`) giữ nguyên 100% logic nghiệp vụ và bảo mật IAM; Frontend `v2/web/` chỉ là lớp hiển thị SPA có kiểu dữ liệu TypeScript chặt chẽ.
   - **Dễ nâng cấp & vận hành:** Khi dev chạy `npm run dev` (Vite proxy `/v1` sang `http://127.0.0.1:8000`); khi đóng gói (`npm run build`), FastAPI có thể mount trực tiếp thư mục `v2/web/dist` để chạy toàn bộ hệ thống trên **1 cổng duy nhất** nếu muốn.
   - **Không phá vỡ kiểm thử hiện có:** Giữ nguyên `v2/app/ui/` (Streamlit) trong suốt quá trình phát triển để toàn bộ 306 bài test Python (`pytest -q`) vẫn xanh 100%.

---

## 2. Mục tiêu, Phi mục tiêu & Ràng buộc (Goals, Non-Goals & Constraints)

### Mục tiêu (Goals)
1. Xây dựng ứng dụng `v2/web/` với **Tailwind CSS + `shadcn/ui` + Lucide Icons + Recharts** mang bản sắc thương hiệu **Gỗ Minh Long** (Đỏ gạch Crimson `#B83A2E`, Xanh than Navy `#1E2A38`, nền Zinc/Slate sáng, font `Inter`/`Plus Jakarta Sans` & `JetBrains Mono` `tabular-nums`).
2. Đạt **100% tương đương tính năng (Feature Parity)** với hệ thống hiện tại qua các endpoint `/v1/*`:
   - Xác thực & phiên đăng nhập (`/login`, `/change-password`, giữ phiên F5 qua cookie/storage + `GET /v1/auth/me`, tự động bắt lỗi `401` về trang đăng nhập).
   - Tách biệt tuyệt đối **Quản trị hệ thống (`quan_tri_he_thong`)** và **Nghiệp vụ (`ceo`, `ke_toan_truong`, `quan_ly_kho`)**:
     - `quan_tri_he_thong` chỉ truy cập **Admin Panel 4-Tab** (`/admin`): Người dùng, Phiên đăng nhập, Dữ liệu Mô phỏng & Dự báo (`synth`), Nhật ký Truy cập.
     - Các vai trò nghiệp vụ truy cập **5 màn hình Điều hành & AI**: Tổng quan (`/overview`), Cảnh báo (`/alerts`), Chat AI (`/chat`), Kế hoạch Hành động (`/actions`), Lịch sử (`/history`).
   - Chuyển đổi nguồn dữ liệu (`Thực tế (real)` / `Mô phỏng (synth)`) ngay trên thanh Header/Sidebar theo đúng `allowed_profiles` của tài khoản, không có banner cảnh báo vàng dư thừa.

### Phi mục tiêu (Non-Goals)
- Không viết lại hay thay đổi hợp đồng dữ liệu (schema) của các endpoint `/v1/*` đang có trên FastAPI (trừ việc thêm cấu hình CORS / static mount cho `v2/web`).
- Không xóa bỏ `v2/app/ui/` (Streamlit) cho đến khi người dùng nghiệm thu xong nhánh `feat/v2-shadcn-ui`.

### Ràng buộc Kỹ thuật (Constraints)
- **Định dạng số & thời gian tiếng Việt:** Tiền tệ quy đổi tự động (`Tỷ ₫`, `Triệu ₫`, dấu phẩy thập phân `42,85 Tỷ ₫`), phần trăm (`18,4%`), thời gian `DD/MM/YYYY HH:mm`.
- **Bảo mật UI:** Không cho phép giả mạo `role` qua query param (`?role=` bị bỏ qua hoàn toàn); mọi quyền hiển thị lấy từ `GET /v1/auth/me`.

---

## 3. Các Phương án Đã Cân nhắc (Approaches)

| Phương án | Mô tả | Đánh đổi | Quyết định |
|---|---|---|---|
| **1. Next.js App Router + `shadcn/ui`** | Full-stack framework của Vercel | Nặng hơn do có tầng SSR/Node runtime không cần thiết khi đã có FastAPI | Không chọn |
| **2. React + Vite + TypeScript + `shadcn/ui` (`v2/web/`)** | SPA chuẩn `shadcn/ui` kết nối REST API FastAPI `/v1/*`, hỗ trợ cả Vite dev proxy lẫn build tĩnh gắn vào FastAPI | Cần đổi nhẹ `next/link` sang `react-router-dom` nếu dán mẫu từ `v0.app` | **Đã chọn** (dễ build, dễ bảo trì, dễ nâng cấp nhất) |
| **3. Giữ Streamlit + chỉnh CSS** | Viết lại `v2/app/ui/theme.py` | Không giải quyết được hiện tượng reload toàn trang và giới hạn widget của Streamlit | Loại bỏ |

---

## 4. Kiến trúc Giao diện & Thiết kế Chi tiết (`v2/web/`)

### 4.1. Cấu trúc Thư mục `v2/web/`
```text
v2/web/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts                 # Proxy /v1 -> http://127.0.0.1:8000 + alias @/ -> ./src/
├── src/
│   ├── main.tsx
│   ├── index.css                  # Tailwind + shadcn CSS variables (Minh Long palette)
│   ├── App.tsx                    # Router + AuthGuard + RoleGuard + AppShell
│   ├── lib/
│   │   ├── utils.ts               # cn() helper, formatVnd(), formatPct(), formatViDateTime()
│   │   ├── api.ts                 # Typed HTTP client cho toàn bộ /v1/auth, /v1/admin, /v1/*
│   │   └── types.ts               # TypeScript interfaces khớp với v2/docs/openapi.json
│   ├── context/
│   │   └── AuthContext.tsx        # Quản lý user, token, activeProfile, login/logout, F5 restore
│   ├── components/
│   │   ├── ui/                    # Các nguyên tử shadcn/ui (Button, Card, Badge, Table, Dialog, Tabs, Sheet, Input, Select, Tooltip)
│   │   └── layout/
│   │       ├── AppShell.tsx       # Collapsible Sidebar (sidebar-07 style) + Header + Outlet
│   │       └── KpiChart.tsx       # Biểu đồ Recharts dùng chung (Area/Bar/Line)
│   └── pages/
│       ├── LoginPage.tsx          # Đăng nhập (/login) + Đổi mật khẩu bắt buộc (/change-password)
│       ├── OverviewPage.tsx       # 1. Tổng quan Điều hành (/overview)
│       ├── AlertsPage.tsx         # 2. Trung tâm Cảnh báo (/alerts)
│       ├── ChatPage.tsx           # 3. Chat AI & Phân tích (/chat)
│       ├── ActionsPage.tsx        # 4. Kế hoạch Hành động (/actions)
│       ├── HistoryPage.tsx        # 5. Lịch sử Truy vấn (/history)
│       └── AdminPage.tsx          # Admin Panel 4-Tab (/admin) cho quan_tri_he_thong
```

### 4.2. Hệ thống Màu sắc & Typography (`shadcn/ui` Theme Tokens)
- **Primary (`--primary`):** Minh Long Crimson `#B83A2E` (HSL `6 60% 45%`) — dùng cho nút hành động chính, điểm nhấn thương hiệu, cột biểu đồ kỳ hiện tại.
- **Secondary / Brand Navy:** `#1E2A38` — dùng cho khối thương hiệu, chuỗi lịch sử trên biểu đồ, bong bóng tin nhắn người dùng.
- **Surface & Borders:** Nền trang `#F8FAFC` (`slate-50`), nền Card `#FFFFFF`, viền `#E2E8F0` (`1px solid`), bóng đổ mảnh `shadow-sm`.
- **Semantic Status:**
  - Tốt / Đạt mục tiêu: Emerald (`#15803D`, nền `#F0FDF4`)
  - Cảnh báo: Amber (`#B45309`, nền `#FFFBEB`)
  - Nguy cấp / Vượt trần: Rose (`#BE123C`, nền `#FFF1F2`)

### 4.3. Đặc tả Từng Màn hình
1. **`LoginPage.tsx` (`/login` & `/change-password`):**
   - Card đăng nhập chính giữa màn hình (`max-w-md`), logo Gỗ Minh Long, ô nhập `username`, `password`, thông báo lỗi rõ ràng (sai mật khẩu, tài khoản bị khóa 15 phút).
   - Khi `user.must_change_password === true` (hoặc người dùng bấm "Đổi mật khẩu" ở menu tài khoản), hiển thị form đổi mật khẩu kiểm tra quy tắc NIST 800-63B (10–128 ký tự, gồm chữ và số).
2. **`AppShell.tsx` (Khung điều hướng chung):**
   - **Sidebar trái:** Logo Gỗ Minh Long, danh sách mục điều hướng theo đúng vai trò (ẩn hoàn toàn 5 trang nghiệp vụ nếu là `quan_tri_he_thong`; ẩn `/admin` nếu là vai trò nghiệp vụ), badge số lượng cảnh báo chưa xem, thông tin người dùng và nút Đổi mật khẩu / Đăng xuất ở chân Sidebar.
   - **Header trên:** Breadcrumb trang hiện tại, bộ chọn **Nguồn dữ liệu** (`Dữ liệu Thực tế` / `Dữ liệu Mô phỏng`, chỉ bật khi `allowed_profiles` có cả 2), và Badge vai trò.
3. **`OverviewPage.tsx` (`/overview`):**
   - Gọi `GET /v1/overview?profile=<activeProfile>`.
   - Hàng trên: Thẻ tóm tắt sức khỏe doanh nghiệp (Điểm báo sáng AI + số lượng KPI đạt / cảnh báo / nguy cấp).
   - Lưới Bento KPI Cards (3 cột trên desktop): Tên KPI, giá trị định dạng tiếng Việt (`tabular-nums`), badge `%` biến động kỳ trước, mini sparkline/bar chart Recharts, nút 📌 Ghim/Bỏ ghim (`POST /v1/pins` / `DELETE /v1/pins/{kpi_key}`) và nút 💬 Hỏi AI (chuyển sang `/chat?kpi=<kpi_key>`).
   - Hàng dưới: Danh sách Cảnh báo nóng & Kế hoạch hành động gần nhất.
4. **`AlertsPage.tsx` (`/alerts`):**
   - Bố cục Master-Detail 2 cột (danh sách cảnh báo bên trái với bộ lọc Mức độ / Trạng thái; chi tiết bằng chứng bên phải).
   - Cột chi tiết hiển thị 3 thẻ chỉ số (`Giá trị thực tế`, `Ngưỡng cảnh báo`, `Kỳ dữ liệu`), biểu đồ chuỗi thời gian bằng chứng (`evidence.series`), nút **✓ Đã xem** (`POST /v1/alerts/{id}/ack`) và Modal **+ Tạo hành động** (`POST /v1/actions`).
5. **`ChatPage.tsx` (`/chat`):**
   - Hỗ trợ nhận ngữ cảnh từ URL (`?kpi=...`, `?dashboard=...`, `?q=...`) và gợi ý câu hỏi mẫu theo vai trò.
   - Luồng hội thoại kiểu `v0.app`: tin nhắn AI hiển thị badge Agent/Route, độ tin cậy (`confidence`), biểu đồ trực tiếp nếu câu trả lời có bảng số liệu/series, ngăn kéo (Accordion/Collapsible) mở xem truy vấn **SQL** và **Nguồn trích dẫn (RAG)**, cùng cụm nút 👍 / 👎 (`POST /v1/feedback`), 📌 Ghim KPI, 🎯 Tạo hành động.
6. **`ActionsPage.tsx` (`/actions`) & `HistoryPage.tsx` (`/history`):**
   - `ActionsPage`: Bảng `shadcn/ui` lọc theo trạng thái (`pending`, `in_progress`, `done`, `cancelled`), hộp thoại tạo mới và cập nhật trạng thái/ghi chú (`PATCH /v1/actions/{id}`).
   - `HistoryPage`: Danh sách lịch sử câu hỏi (`GET /v1/history`), ô tìm kiếm nhanh, nút mở lại câu hỏi trong Chat và nút Xoá lịch sử (`DELETE /v1/history`).
7. **`AdminPage.tsx` (`/admin` — chỉ dành cho `quan_tri_he_thong`):**
   - **Tab 1 (`👥 Người dùng`):** Bảng người dùng có tìm kiếm/lọc vai trò/trạng thái, Dialog tạo tài khoản mới, banner hiển thị mật khẩu tạm 1 lần có nút Copy, Dialog sửa vai trò/nguồn dữ liệu/vô hiệu hoá/mở khoá/reset mật khẩu.
   - **Tab 2 (`🔐 Phiên đăng nhập`):** Danh sách phiên đang hoạt động (`GET /v1/admin/sessions`) + nút Thu hồi phiên (`DELETE /v1/admin/sessions/{id}`).
   - **Tab 3 (`⚙️ Dữ liệu Mô phỏng & Dự báo synth`):** Thẻ trạng thái dữ liệu mô phỏng (`GET /v1/admin/simulation/status`) + form chạy cập nhật mô phỏng cuối tháng (`POST /v1/admin/simulation/run`).
   - **Tab 4 (`📜 Nhật ký Truy cập`):** Bảng tra cứu `auth_audit_log` lọc theo loại sự kiện và username (`GET /v1/admin/audit-logs`).

---

## 5. Tích hợp với FastAPI & Kiểm thử

1. **Tích hợp FastAPI (`v2/app/api/main.py`):**
   - Bật `CORSMiddleware` cho `http://localhost:5173` và `http://127.0.0.1:5173` (cổng Vite dev).
   - Nếu thư mục `v2/web/dist` tồn tại (sau khi chạy `npm run build`), tự động mount static SPA tại `/app` (hoặc `/`) để có thể chạy production chỉ với 1 tiến trình FastAPI.
2. **Chiến lược Kiểm thử:**
   - Unit test cho bộ formatter tiếng Việt & API client trong `v2/web/` (`vitest`).
   - Kiểm tra build tĩnh `npm run build` (`tsc && vite build`) không có lỗi TypeScript.
   - Toàn bộ 306 bài test Python hiện có trong `v2/tests/` tiếp tục pass 100%.
