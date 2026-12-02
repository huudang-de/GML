# Thư mục Tài liệu (`docs/`) — Gỗ Minh Long AI Business Assistant

## 1. Tài liệu Kiến trúc, Tổng quan & Hướng dẫn sử dụng
- [Introduce_architecture_overall.md](./Introduce_architecture_overall.md) — Giới thiệu kiến trúc tổng thể hệ thống.
- [AI_Business_Assistant_v2_Architecture_Detail.md](./AI_Business_Assistant_v2_Architecture_Detail.md) — Chi tiết kiến trúc v2 (bản cập nhật mới nhất).
- [AI_Business_Assistant_v2_Plan.md](./AI_Business_Assistant_v2_Plan.md) — Kế hoạch tổng thể triển khai v2.
- [HUONG_DAN_TAO_TAI_KHOAN_VA_DANG_NHAP.md](./HUONG_DAN_TAO_TAI_KHOAN_VA_DANG_NHAP.md) — Hướng dẫn tạo tài khoản IAM, đăng nhập và đổi mật khẩu.
- [Technical_terms.md](./Technical_terms.md) — Bảng giải thích thuật ngữ kỹ thuật.

---

## 2. Kế hoạch Triển khai (`docs/plans/`)

### `01-v1-baseline/` — Baseline v1 & Đánh giá ban đầu
- [AI_Business_Assistant_v1_Plan.md](./plans/01-v1-baseline/AI_Business_Assistant_v1_Plan.md)
- [2026-11-08-v1-limitations-and-clean-baseline-plan.md](./plans/01-v1-baseline/2026-11-08-v1-limitations-and-clean-baseline-plan.md)

### `02-v2-initial-phases/` — 4 Phase nền tảng v2 (2026-11-08)
- [2026-11-08-v2-phase-1-data-and-security-plan.md](./plans/02-v2-initial-phases/2026-11-08-v2-phase-1-data-and-security-plan.md)
- [2026-11-08-v2-phase-2-knowledge-and-sql-plan.md](./plans/02-v2-initial-phases/2026-11-08-v2-phase-2-knowledge-and-sql-plan.md)
- [2026-11-08-v2-phase-3-rag-and-agents-plan.md](./plans/02-v2-initial-phases/2026-11-08-v2-phase-3-rag-and-agents-plan.md)
- [2026-11-08-v2-phase-4-orchestrator-api-and-ui-plan.md](./plans/02-v2-initial-phases/2026-11-08-v2-phase-4-orchestrator-api-and-ui-plan.md)

### `03-v2-dataagent-revision/` — Nâng cấp theo DataAgent (`P1r–P4r`, 2026-11-15)
- [2026-11-15-dataagent-adoption-impact-analysis.md](./plans/03-v2-dataagent-revision/2026-11-15-dataagent-adoption-impact-analysis.md)
- [2026-11-15-v2-p1r-data-and-rbac-revision-plan.md](./plans/03-v2-dataagent-revision/2026-11-15-v2-p1r-data-and-rbac-revision-plan.md)
- [2026-11-15-v2-p2r-knowledge-revision-plan.md](./plans/03-v2-dataagent-revision/2026-11-15-v2-p2r-knowledge-revision-plan.md)
- [2026-11-15-v2-p3r-agents-revision-plan.md](./plans/03-v2-dataagent-revision/2026-11-15-v2-p3r-agents-revision-plan.md)
- [2026-11-15-v2-p4r-api-and-ui-revision-plan.md](./plans/03-v2-dataagent-revision/2026-11-15-v2-p4r-api-and-ui-revision-plan.md)

### `04-v2-ux-and-iam/` — Giao diện Minh Long, `shadcn/ui` & Hệ thống Đăng nhập / Admin IAM (2026-11-18 .. 2026-11-25)
- [2026-11-18-v2-ux-minh-long-redesign-plan.md](./plans/04-v2-ux-and-iam/2026-11-18-v2-ux-minh-long-redesign-plan.md)
- [2026-11-18-v2-login-iam-admin-design.md](./plans/04-v2-ux-and-iam/2026-11-18-v2-login-iam-admin-design.md)
- [2026-11-18-v2-login-iam-admin-plan.md](./plans/04-v2-ux-and-iam/2026-11-18-v2-login-iam-admin-plan.md)
- [2026-11-25-v2-shadcn-ui-redesign-design.md](./plans/04-v2-ux-and-iam/2026-11-25-v2-shadcn-ui-redesign-design.md)
- [2026-11-25-v2-shadcn-ui-redesign-plan.md](./plans/04-v2-ux-and-iam/2026-11-25-v2-shadcn-ui-redesign-plan.md)

### `05-v2-semantic-sql-and-abstention/` — Cải tiến Semantic SQL, Bảng Đa Dòng (`Top-N`) & Abstention Gate (2026-11-25)
- [2026-11-25-v2-semantic-sql-and-abstention-design.md](./plans/05-v2-semantic-sql-and-abstention/2026-11-25-v2-semantic-sql-and-abstention-design.md)
- [2026-11-25-v2-semantic-sql-and-abstention-plan.md](./plans/05-v2-semantic-sql-and-abstention/2026-11-25-v2-semantic-sql-and-abstention-plan.md)

### `06-v2-multi-kpi-trend-and-advisor/` — Kết hợp Đa KPI Cùng Chủ đề, `TrendAnalyst`, `DecisionAdvisor` & 5 Bài luận Mẫu Tham chiếu (2026-11-26)
- [2026-11-26-v2-multi-kpi-trend-and-advisor-design.md](./plans/06-v2-multi-kpi-trend-and-advisor/2026-11-26-v2-multi-kpi-trend-and-advisor-design.md)
- [2026-11-26-v2-multi-kpi-trend-and-advisor-plan.md](./plans/06-v2-multi-kpi-trend-and-advisor/2026-11-26-v2-multi-kpi-trend-and-advisor-plan.md)

### `07-v2-adaptive-5-mode-response/` — 5 Chế độ Phản hồi Thích ứng (`ResponseMode`) & Live Alert Triage (2026-12-02)
- [2026-12-02-v2-adaptive-5-mode-response-design.md](./plans/07-v2-adaptive-5-mode-response/2026-12-02-v2-adaptive-5-mode-response-design.md)
- [2026-12-02-v2-adaptive-5-mode-response-plan.md](./plans/07-v2-adaptive-5-mode-response/2026-12-02-v2-adaptive-5-mode-response-plan.md)
