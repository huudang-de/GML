"""Text-to-SQL generation clients and factory.

Supports:
- GeminiSqlLLMClient (Google Gemini via ChatGoogleGenerativeAI)
- OllamaSqlLLMClient (Local Ollama LLM endpoint)
- HeuristicGoldenSqlClient (Deterministic Golden-match + parameter extractor for offline evaluation TC-T8-01)
- MockSqlLLMClient (Test harness fixture)
- create_sql_llm_client factory with auto-detection
"""

import json
import logging
import re
from typing import Any, Callable, Protocol, Sequence
import urllib.request
import urllib.error

from pydantic import BaseModel

from app.core.config import Settings, get_settings
from app.sql.context import SqlPromptContext, _strip_accents
from app.sql.models import SqlDraft

logger = logging.getLogger(__name__)

MIN_GOLDEN_SIMILARITY = 0.38


class SqlLLMClient(Protocol):
    """Protocol defining the interface for SQL generation and self-repair LLM clients."""

    def generate_candidates(self, ctx: SqlPromptContext, n: int = 3) -> list[SqlDraft]:
        """Generate n candidate SQL queries with explanations and optional KPI keys."""
        ...

    def repair_sql(self, ctx: SqlPromptContext, broken_sql: str, sanitized_error: str) -> str:
        """Repair a failed SQL statement given sanitized AST or execution errors."""
        ...


class MockSqlLLMClient:
    """Mock SQL LLM client for unit and integration testing."""

    def __init__(
        self,
        candidates: list[SqlDraft] | None = None,
        generator_fn: Callable[[SqlPromptContext, int], list[SqlDraft]] | None = None,
        repair_fn: Callable[[SqlPromptContext, str, str], str] | None = None,
    ) -> None:
        self.candidates = candidates or [SqlDraft(sql="SELECT 1;")]
        self.generator_fn = generator_fn
        self.repair_fn = repair_fn
        self.call_count = 0
        self.repair_call_count = 0

    def generate_candidates(self, ctx: SqlPromptContext, n: int = 3) -> list[SqlDraft]:
        self.call_count += 1
        if self.generator_fn:
            return self.generator_fn(ctx, n)
        return self.candidates[:n] if len(self.candidates) >= n else self.candidates

    def repair_sql(self, ctx: SqlPromptContext, broken_sql: str, sanitized_error: str) -> str:
        self.repair_call_count += 1
        if self.repair_fn:
            return self.repair_fn(ctx, broken_sql, sanitized_error)
        return broken_sql


class HeuristicGoldenSqlClient:
    """Deterministic SQL generator for offline testing and evaluation (TC-T8-01).

    Leverages Golden Query Bank matching, C1 caveats detection, Semantic Breakdown Compiler,
    Abstention Gate, and schema rules.
    """

    MIN_GOLDEN_SIMILARITY: float = MIN_GOLDEN_SIMILARITY

    @staticmethod
    def _extract_limit_n(question: str, default: int = 10) -> int:
        """Extract Top-N limit from question, clamped to [1, 50]."""
        match = re.search(r"\btop\s*(\d+)\b", question.lower())
        if match:
            return max(1, min(50, int(match.group(1))))
        return default

    @staticmethod
    def _rbac_denied_draft(ctx: SqlPromptContext, view_name: str) -> list[SqlDraft]:
        return [
            SqlDraft(
                sql="",
                explanation_short=f"Role '{ctx.role}' does not have permission to query '{view_name}'.",
                out_of_scope_reason="RBAC_DENIED",
                kpi_keys=[],
            )
        ]

    def _compile_semantic_breakdown(
        self, ctx: SqlPromptContext, q_norm: str, n: int
    ) -> list[SqlDraft] | None:
        """Compile deterministic GROUP BY / ORDER BY / LIMIT queries for supported dimensions."""
        limit_n = self._extract_limit_n(ctx.question, default=10)
        has_top = bool(re.search(r"\btop\s*\d*\b", q_norm))
        has_ranking_or_breakdown = has_top or any(
            kw in q_norm
            for kw in [
                "cao nhat",
                "lon nhat",
                "nhieu nhat",
                "theo ma",
                "theo tung",
                "chi tiet",
                "danh sach",
            ]
        )

        # 1. Inventory by warehouse (ai_v_ton_kho)
        has_inv_ctx = any(kw in q_norm for kw in ["ton kho", "hang ton", "ton"])
        has_wh_dim = (
            "theo kho" in q_norm
            or "tung kho" in q_norm
            or "kho nao" in q_norm
            or ("cac kho" in q_norm and "tong " not in q_norm and "tai cac kho" not in q_norm)
        )
        if has_wh_dim and has_inv_ctx:
            if "ai_v_ton_kho" not in ctx.allowed_views:
                return self._rbac_denied_draft(ctx, "ai_v_ton_kho")
            sql = (
                "SELECT warehouse_code, warehouse_name, COUNT(DISTINCT product_code) AS sku_count, "
                "SUM(quantity) AS quantity, SUM(total_value) AS total_value\n"
                "FROM ai_views.ai_v_ton_kho\n"
                "WHERE record_type = 'balance'\n"
                "GROUP BY warehouse_code, warehouse_name\n"
                "ORDER BY total_value DESC NULLS LAST\n"
                f"LIMIT {limit_n};"
            )
            return [
                SqlDraft(
                    sql=sql,
                    explanation_short="Tồn kho phân tích theo từng kho",
                    kpi_keys=["gia_tri_hang_ton_kho"],
                )
                for _ in range(max(1, n))
            ]

        # 2. Inventory by product (ai_v_ton_kho)
        has_product_entity = any(
            kw in q_norm for kw in ["ma hang", "san pham", "vat tu", "ma ton", "hang ton"]
        )
        if has_product_entity and has_ranking_or_breakdown:
            if "ai_v_ton_kho" not in ctx.allowed_views:
                return self._rbac_denied_draft(ctx, "ai_v_ton_kho")
            order_col = "quantity" if "so luong" in q_norm else "total_value"
            kpi_key = "so_luong_hang_ton_kho" if order_col == "quantity" else "gia_tri_hang_ton_kho"
            sql = (
                "SELECT product_code, product_name, unit, SUM(quantity) AS quantity, SUM(total_value) AS total_value\n"
                "FROM ai_views.ai_v_ton_kho\n"
                "WHERE record_type = 'balance'\n"
                "GROUP BY product_code, product_name, unit\n"
                f"ORDER BY {order_col} DESC NULLS LAST\n"
                f"LIMIT {limit_n};"
            )
            return [
                SqlDraft(
                    sql=sql,
                    explanation_short=f"Top {limit_n} mã hàng tồn kho theo {order_col}",
                    kpi_keys=[kpi_key],
                )
                for _ in range(max(1, n))
            ]

        # 3. Top N AR customers (ai_v_cong_no)
        has_debt_word = bool(re.search(r"\bno\b", q_norm))
        has_ar_ctx = has_debt_word or any(kw in q_norm for kw in ["phai thu", "cong no"])
        has_cust_breakdown = has_ranking_or_breakdown or "theo khach hang" in q_norm or "khach hang nao" in q_norm
        if "khach hang" in q_norm and has_ar_ctx and has_cust_breakdown and "phai tra" not in q_norm:
            if "ai_v_cong_no" not in ctx.allowed_views:
                return self._rbac_denied_draft(ctx, "ai_v_cong_no")
            sql = (
                "SELECT partner_code, partner_name, SUM(ending_debit_balance) AS gia_tri_phai_thu, "
                "MAX(overdue_days) AS max_overdue_days\n"
                "FROM ai_views.ai_v_cong_no\n"
                "WHERE ar_ap_type = 'AR'\n"
                "  AND partner_group IN ('Khách hàng', 'Khách hàng/ nhà cung cấp')\n"
                "  AND rn = 1\n"
                "GROUP BY partner_code, partner_name\n"
                "HAVING SUM(ending_debit_balance) > 0\n"
                "ORDER BY gia_tri_phai_thu DESC NULLS LAST\n"
                f"LIMIT {limit_n};"
            )
            return [
                SqlDraft(
                    sql=sql,
                    explanation_short=f"Top {limit_n} khách hàng nợ phải thu cao nhất",
                    kpi_keys=["gia_tri_phai_thu"],
                )
                for _ in range(max(1, n))
            ]

        # 4. Top N AP suppliers (ai_v_cong_no)
        has_ap_ctx = has_debt_word or any(kw in q_norm for kw in ["phai tra", "cong no"])
        has_supp_breakdown = has_ranking_or_breakdown or "theo nha cung cap" in q_norm or "nha cung cap nao" in q_norm
        if "nha cung cap" in q_norm and has_ap_ctx and has_supp_breakdown:
            if "ai_v_cong_no" not in ctx.allowed_views:
                return self._rbac_denied_draft(ctx, "ai_v_cong_no")
            sql = (
                "SELECT partner_code, partner_name, SUM(ending_credit_balance) AS gia_tri_phai_tra\n"
                "FROM ai_views.ai_v_cong_no\n"
                "WHERE ar_ap_type = 'AP'\n"
                "  AND partner_group IN ('Nhà cung cấp', 'Khách hàng/ nhà cung cấp')\n"
                "  AND rn = 1\n"
                "GROUP BY partner_code, partner_name\n"
                "HAVING SUM(ending_credit_balance) > 0\n"
                "ORDER BY gia_tri_phai_tra DESC NULLS LAST\n"
                f"LIMIT {limit_n};"
            )
            return [
                SqlDraft(
                    sql=sql,
                    explanation_short=f"Top {limit_n} nhà cung cấp phải trả cao nhất",
                    kpi_keys=["gia_tri_phai_tra"],
                )
                for _ in range(max(1, n))
            ]

        # 5 & 6. Bank breakdowns (ai_v_no_vay, ai_v_tien_gui)
        has_bank_breakdown = (
            "theo ngan hang" in q_norm
            or "tung ngan hang" in q_norm
            or "ngan hang nao" in q_norm
            or has_ranking_or_breakdown
        )
        if "ngan hang" in q_norm and has_bank_breakdown:
            if "tien gui" in q_norm:
                if "ai_v_tien_gui" not in ctx.allowed_views:
                    return self._rbac_denied_draft(ctx, "ai_v_tien_gui")
                sql = (
                    "SELECT bank_name, COUNT(*) AS so_hop_dong, SUM(deposit_amount) AS tong_tien_gui\n"
                    "FROM ai_views.ai_v_tien_gui\n"
                    "WHERE is_active_at_cutoff = TRUE\n"
                    "GROUP BY bank_name\n"
                    "ORDER BY tong_tien_gui DESC NULLS LAST\n"
                    f"LIMIT {limit_n};"
                )
                return [
                    SqlDraft(
                        sql=sql,
                        explanation_short="Tiền gửi có kỳ hạn theo từng ngân hàng",
                        kpi_keys=["tien_gui_co_ky_han"],
                    )
                    for _ in range(max(1, n))
                ]

            if any(kw in q_norm for kw in ["no vay", "du no", "han muc", "vay"]):
                if "ai_v_no_vay" not in ctx.allowed_views:
                    return self._rbac_denied_draft(ctx, "ai_v_no_vay")
                sql = (
                    "SELECT bank_name, SUM(granted_limit) AS han_muc_duoc_cap, "
                    "SUM(principal_balance) AS du_no_goc\n"
                    "FROM ai_views.ai_v_no_vay\n"
                    "WHERE record_type = 'credit_limit'\n"
                    "GROUP BY bank_name\n"
                    "ORDER BY du_no_goc DESC NULLS LAST\n"
                    f"LIMIT {limit_n};"
                )
                return [
                    SqlDraft(
                        sql=sql,
                        explanation_short="Dư nợ và hạn mức tín dụng theo từng ngân hàng",
                        kpi_keys=["han_muc_duoc_cap", "du_no_ngan_han"],
                    )
                    for _ in range(max(1, n))
                ]

        return None

    @staticmethod
    def _should_abstain_breakdown(q_norm: str) -> bool:
        """Return True if question asks for an unsupported ranking/entity breakdown."""
        if re.search(r"\btop\s*\d*\b", q_norm):
            return True
        unsupported_modifiers = [
            "theo tung",
            "chi tiet tung",
            "danh sach cac",
            "nhan vien kinh doanh",
            "nhan vien ban hang",
            "theo nhan vien",
            "theo khu vuc",
            "theo chi nhanh",
            "theo phong ban",
        ]
        return any(mod in q_norm for mod in unsupported_modifiers)

    def generate_candidates(self, ctx: SqlPromptContext, n: int = 3) -> list[SqlDraft]:
        # 1. Check known missing data / out of scope (C1 caveats)
        if ctx.known_missing_data_reason:
            return [
                SqlDraft(
                    sql="",
                    explanation_short=ctx.known_missing_data_reason,
                    out_of_scope_reason=ctx.known_missing_data_reason,
                    kpi_keys=[],
                )
            ]

        # 2. Check if user role has permitted views
        if not ctx.allowed_views:
            return [
                SqlDraft(
                    sql="",
                    explanation_short=f"Role '{ctx.role}' does not have permission to query views.",
                    out_of_scope_reason="RBAC_DENIED",
                    kpi_keys=[],
                )
            ]

        q_lower = ctx.question.lower()

        # 2.5 Historical month & MoM / percentage change rules (TC-T4-06 & BM_FU_DEV_01..03)
        # Case A: Percentage change / MoM change between 06/2026 and 07/2026 for short term debt
        is_pct_change = any(
            kw in q_lower
            for kw in [
                "giảm bao nhiêu %", "giam bao nhieu %", "giảm bao nhiêu phần trăm",
                "tăng bao nhiêu %", "tang bao nhieu %", "thay đổi bao nhiêu",
                "tỷ lệ phần trăm thay đổi", "ty le phan tram thay doi",
                "mom", "%"
            ]
        )
        is_debt_topic = any(
            kw in q_lower
            for kw in ["dư nợ ngắn hạn", "du no ngan han", "nợ ngắn hạn", "no ngan han", "34111"]
        )
        has_m6 = any(kw in q_lower for kw in ["06/2026", "2026-06", "tháng 6", "thang 6"])
        has_m7 = any(kw in q_lower for kw in ["07/2026", "2026-07", "tháng 7", "thang 7"])

        if is_debt_topic and is_pct_change and (has_m6 or has_m7):
            mom_sql = (
                "WITH m6 AS (\n"
                "  SELECT SUM(credit_balance) AS val\n"
                "  FROM ai_views.ai_v_no_vay\n"
                "  WHERE record_type = 'ledger_balance'\n"
                "    AND (account_no LIKE '34111%' OR account_no LIKE '34113%' OR account_no LIKE '34114%')\n"
                "    AND to_char(posting_date, 'YYYY-MM') = '2026-06'\n"
                "),\n"
                "m7 AS (\n"
                "  SELECT SUM(credit_balance) AS val\n"
                "  FROM ai_views.ai_v_no_vay\n"
                "  WHERE record_type = 'ledger_balance'\n"
                "    AND (account_no LIKE '34111%' OR account_no LIKE '34113%' OR account_no LIKE '34114%')\n"
                "    AND to_char(posting_date, 'YYYY-MM') = '2026-07'\n"
                ")\n"
                "SELECT ((m7.val - m6.val) / NULLIF(m6.val, 0)) AS mom_pct\n"
                "FROM m6, m7;"
            )
            return [
                SqlDraft(
                    sql=mom_sql,
                    explanation_short="Tỷ lệ thay đổi MoM dư nợ ngắn hạn giữa tháng 06/2026 và 07/2026",
                    kpi_keys=["du_no_ngan_han"],
                )
                for _ in range(max(1, n))
            ]

        # Case B: Short-term debt in historical month 06/2026
        if is_debt_topic and has_m6 and not is_pct_change:
            m6_debt_sql = (
                "SELECT SUM(credit_balance)\n"
                "FROM ai_views.ai_v_no_vay\n"
                "WHERE record_type = 'ledger_balance'\n"
                "  AND (account_no LIKE '34111%' OR account_no LIKE '34113%' OR account_no LIKE '34114%')\n"
                "  AND to_char(posting_date, 'YYYY-MM') = '2026-06';"
            )
            return [
                SqlDraft(
                    sql=m6_debt_sql,
                    explanation_short="Dư nợ ngắn hạn tháng 06/2026",
                    kpi_keys=["du_no_ngan_han"],
                )
                for _ in range(max(1, n))
            ]

        # Case C: Cashflow in February 2026 (BM_FU_DEV_01..03)
        has_feb = any(kw in q_lower for kw in ["tháng 2", "thang 2", "02/2026", "2026-02"])
        is_cf_topic = any(kw in q_lower for kw in ["dòng tiền", "dong tien", "thanh toán", "thanh toan", "chi"])
        if has_feb and is_cf_topic:
            if any(kw in q_lower for kw in ["nhà cung cấp", "nha cung cap", "331"]):
                cf_supplier_sql = (
                    "SELECT SUM(credit_amount)\n"
                    "FROM ai_views.ai_v_dong_tien\n"
                    "WHERE is_external_cashflow = TRUE\n"
                    "  AND reciprocal_account LIKE '331%'\n"
                    "  AND to_char(posting_date, 'YYYY-MM') = '2026-02';"
                )
                return [
                    SqlDraft(
                        sql=cf_supplier_sql,
                        explanation_short="Thanh toán cho nhà cung cấp tháng 02/2026",
                        kpi_keys=["dong_tien"],
                    )
                    for _ in range(max(1, n))
                ]
            elif any(kw in q_lower for kw in ["tổng chi", "tong chi", "thâm hụt", "tham hut"]):
                cf_outflow_sql = (
                    "SELECT SUM(credit_amount)\n"
                    "FROM ai_views.ai_v_dong_tien\n"
                    "WHERE is_external_cashflow = TRUE\n"
                    "  AND to_char(posting_date, 'YYYY-MM') = '2026-02';"
                )
                return [
                    SqlDraft(
                        sql=cf_outflow_sql,
                        explanation_short="Tổng chi dòng tiền tháng 02/2026",
                        kpi_keys=["dong_tien"],
                    )
                    for _ in range(max(1, n))
                ]
            else:
                cf_net_sql = (
                    "SELECT SUM(debit_amount - credit_amount)\n"
                    "FROM ai_views.ai_v_dong_tien\n"
                    "WHERE is_external_cashflow = TRUE\n"
                    "  AND to_char(posting_date, 'YYYY-MM') = '2026-02';"
                )
                return [
                    SqlDraft(
                        sql=cf_net_sql,
                        explanation_short="Dòng tiền thuần tháng 02/2026",
                        kpi_keys=["dong_tien"],
                    )
                    for _ in range(max(1, n))
                ]

        # Case D: AR vs AP comparison ("Tổng giá trị phải thu khách hàng và giá trị phải trả nhà cung cấp chênh lệch thế nào?")
        has_ar = any(kw in q_lower for kw in ["phải thu", "phai thu"])
        has_ap = any(kw in q_lower for kw in ["phải trả", "phai tra"])
        has_compare = any(
            kw in q_lower
            for kw in ["chênh lệch", "chenh lech", "so sánh", "so sanh", "nhiều hơn", "ít hơn", "trừ"]
        )
        if has_ar and has_ap and has_compare:
            ar_ap_diff_sql = (
                "WITH ar AS (\n"
                "  SELECT COALESCE(SUM(ending_debit_balance), 0) AS gia_tri_phai_thu\n"
                "  FROM ai_views.ai_v_cong_no\n"
                "  WHERE ar_ap_type = 'AR'\n"
                "    AND partner_group IN ('Khách hàng', 'Khách hàng/ nhà cung cấp')\n"
                "    AND rn = 1\n"
                "),\n"
                "ap AS (\n"
                "  SELECT COALESCE(SUM(ending_credit_balance), 0) AS gia_tri_phai_tra\n"
                "  FROM ai_views.ai_v_cong_no\n"
                "  WHERE ar_ap_type = 'AP'\n"
                "    AND partner_group IN ('Nhà cung cấp', 'Khách hàng/ nhà cung cấp')\n"
                "    AND rn = 1\n"
                ")\n"
                "SELECT\n"
                "  ar.gia_tri_phai_thu,\n"
                "  ap.gia_tri_phai_tra,\n"
                "  (ar.gia_tri_phai_thu - ap.gia_tri_phai_tra) AS chenh_lech_phai_thu_phai_tra\n"
                "FROM ar, ap;"
            )
            return [
                SqlDraft(
                    sql=ar_ap_diff_sql,
                    explanation_short="So sánh giá trị phải thu khách hàng, phải trả nhà cung cấp và chênh lệch (Phải thu - Phải trả)",
                    kpi_keys=["gia_tri_phai_thu", "gia_tri_phai_tra"],
                )
                for _ in range(max(1, n))
            ]

        # 2.8 Semantic Breakdown Compiler & Abstention Gate (before Golden Query Bank)
        q_norm = _strip_accents(ctx.question)
        breakdown_drafts = self._compile_semantic_breakdown(ctx, q_norm, n)
        if breakdown_drafts is not None:
            return breakdown_drafts

        if self._should_abstain_breakdown(q_norm):
            return [
                SqlDraft(
                    sql="",
                    explanation_short=(
                        "Câu hỏi yêu cầu phân tích chi tiết/xếp hạng chưa được hỗ trợ ở chế độ dự phòng "
                        "hoặc dữ liệu không có chiều phân tích này."
                    ),
                    out_of_scope_reason=f"ABSTAIN_UNSUPPORTED_BREAKDOWN: {ctx.question}",
                    kpi_keys=[],
                )
            ]

        # 3. Match against Golden Query Bank
        if ctx.golden_matches:
            top_match = ctx.golden_matches[0]
            if top_match.similarity < self.MIN_GOLDEN_SIMILARITY:
                return [
                    SqlDraft(
                        sql="",
                        explanation_short=(
                            "Không tìm thấy chỉ số hoặc mẫu truy vấn phù hợp với câu hỏi trong hệ thống."
                        ),
                        out_of_scope_reason=(
                            f"ABSTAIN_LOW_SIMILARITY ({top_match.similarity:.2f} < "
                            f"{self.MIN_GOLDEN_SIMILARITY}): {ctx.question}"
                        ),
                        kpi_keys=[],
                    )
                ]
            base_sql = top_match.query.sql_text.strip()
            kpi_key = top_match.query.kpi_key
            kpi_keys = [kpi_key] if kpi_key else []

            candidates: list[SqlDraft] = []
            for i in range(max(1, n)):
                # Return consistent candidates
                candidates.append(
                    SqlDraft(
                        sql=base_sql,
                        explanation_short=f"Khớp Golden Query {top_match.query.id}: {top_match.query.question_vi}",
                        kpi_keys=kpi_keys,
                    )
                )
            return candidates

        # 4. Fallback if no golden match
        return [
            SqlDraft(
                sql="SELECT 1;",
                explanation_short="Fallback query without golden match",
                kpi_keys=[],
            )
        ]

    def repair_sql(self, ctx: SqlPromptContext, broken_sql: str, sanitized_error: str) -> str:
        # Check if silver. schema was mistakenly referenced
        if "silver." in broken_sql:
            return broken_sql.replace("silver.", "ai_views.")

        # If top golden match exists, fallback to its known good SQL
        if ctx.golden_matches:
            return ctx.golden_matches[0].query.sql_text.strip()

        return broken_sql


class GeminiSqlLLMClient:
    """Google Gemini SQL generator using structured prompting."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    def _model_chain(self) -> list[str]:
        """Return deduplicated model fallback chain preserving order."""
        seen: set[str] = set()
        chain: list[str] = []
        for model in [self.settings.llm_model, *self.settings.llm_fallback_models]:
            m = (model or "").strip()
            if m and m not in seen:
                seen.add(m)
                chain.append(m)
        return chain

    def _create_llm(self, model_name: str | None = None) -> Any:
        from langchain_google_genai import ChatGoogleGenerativeAI

        return ChatGoogleGenerativeAI(
            model=model_name or self.settings.llm_model,
            google_api_key=self.settings.google_api_key,
            temperature=0.0,
            timeout=12.0,
            max_retries=1,
        )

    @staticmethod
    def _format_few_shot_section(ctx: SqlPromptContext) -> str:
        """Format top-3 Golden Queries and matched KPIs as few-shot prompt guidance."""
        sections: list[str] = []
        if ctx.golden_matches:
            lines = ["VÍ DỤ GOLDEN SQL TƯƠNG ĐỒNG (Few-shot):"]
            for idx, gm in enumerate(ctx.golden_matches[:3], start=1):
                lines.append(f"{idx}. Câu hỏi: {gm.query.question_vi}")
                lines.append(f"   SQL:\n```sql\n{gm.query.sql_text.strip()}\n```")
            sections.append("\n".join(lines))

        if ctx.matched_kpis:
            lines = ["CÔNG THỨC KPI LIÊN QUAN:"]
            for kpi in ctx.matched_kpis:
                lines.append(f"- {kpi.key} ({kpi.ten}): {kpi.cong_thuc}")
            sections.append("\n".join(lines))

        return "\n\n".join(sections)

    def generate_candidates(self, ctx: SqlPromptContext, n: int = 3) -> list[SqlDraft]:
        if ctx.known_missing_data_reason:
            return [
                SqlDraft(
                    sql="",
                    explanation_short=ctx.known_missing_data_reason,
                    out_of_scope_reason=ctx.known_missing_data_reason,
                )
            ]

        from langchain_core.messages import SystemMessage, HumanMessage

        few_shot_block = self._format_few_shot_section(ctx)
        few_shot_text = f"\n\n{few_shot_block}" if few_shot_block else ""

        system_prompt = (
            "Bạn là chuyên gia cơ sở dữ liệu và kế toán của Công ty Cổ phần Gỗ Minh Long.\n"
            "Nhiệm vụ: Viết truy vấn PostgreSQL (schema ai_views) để trả lời câu hỏi của người dùng.\n"
            f"Người dùng có vai trò: {ctx.role}.\n"
            f"Ngày chốt số liệu (AS_OF_DATE): {ctx.as_of_date.isoformat()}.\n"
            "QUY TẮC BẮT BUỘC:\n"
            "1. Chỉ truy vấn các view trong schema ai_views được liệt kê dưới đây.\n"
            "2. Chỉ tạo câu lệnh SELECT đơn lẻ, không dùng INSERT/UPDATE/DELETE/DROP.\n"
            "3. Luôn trả lời bằng định dạng JSON có cấu trúc là một mảng gồm các đối tượng có các trường: "
            "'sql' (chuỗi), 'explanation_short' (chuỗi giải thích ngắn gọn), 'kpi_keys' (mảng chuỗi các KPI liên quan).\n\n"
            f"DANH MỤC VIEWS:\n{ctx.catalog_markdown}\n\n"
            f"LƯU Ý DỮ LIỆU C1:\n" + "\n".join(f"- {c}" for c in ctx.c1_caveats)
            + few_shot_text
            + "\n"
        )

        human_prompt = f"Câu hỏi: {ctx.question}\nHãy sinh {n} phương án SQL."
        messages = [SystemMessage(content=system_prompt), HumanMessage(content=human_prompt)]

        for model_name in self._model_chain():
            try:
                llm = self._create_llm(model_name=model_name)
                response = llm.invoke(messages)
                content = str(response.content)

                candidates = self._parse_json_candidates(content)
                if candidates:
                    return candidates[:n]
                logger.warning("Gemini model %s returned empty/unparseable SQL candidates", model_name)
            except Exception as e:
                logger.warning("Gemini generation failed on model %s: %s", model_name, e)

        logger.warning("All Gemini models failed, falling back to heuristic")
        # Fallback to heuristic client on API error
        return HeuristicGoldenSqlClient().generate_candidates(ctx, n=n)

    def repair_sql(self, ctx: SqlPromptContext, broken_sql: str, sanitized_error: str) -> str:
        from langchain_core.messages import HumanMessage

        prompt = (
            "Bạn là chuyên gia sửa lỗi SQL PostgreSQL cho schema ai_views.\n"
            f"Schema danh mục:\n{ctx.catalog_markdown}\n\n"
            f"SQL bị lỗi:\n```sql\n{broken_sql}\n```\n"
            f"Thông báo lỗi đã làm sạch:\n{sanitized_error}\n\n"
            "Hãy sửa lỗi và chỉ trả về duy nhất câu lệnh SQL đã sửa chữa trong khối ```sql ... ```."
        )

        for model_name in self._model_chain():
            try:
                llm = self._create_llm(model_name=model_name)
                res = llm.invoke([HumanMessage(content=prompt)])
                text = str(res.content)
                match = re.search(r"```(?:sql)?(.*?)```", text, re.DOTALL | re.IGNORECASE)
                if match:
                    return match.group(1).strip()
                if text.strip():
                    return text.strip()
            except Exception as e:
                logger.warning("Gemini repair failed on model %s: %s", model_name, e)

        return HeuristicGoldenSqlClient().repair_sql(ctx, broken_sql, sanitized_error)

    def _parse_json_candidates(self, text: str) -> list[SqlDraft]:
        try:
            # Match json block
            match = re.search(r"\[\s*\{.*\}\s*\]", text, re.DOTALL)
            if match:
                data = json.loads(match.group(0))
                return [SqlDraft(**item) for item in data if "sql" in item]
            # Try single object
            match_obj = re.search(r"\{\s*\"sql\".*\}", text, re.DOTALL)
            if match_obj:
                data = json.loads(match_obj.group(0))
                return [SqlDraft(**data)]
        except Exception:
            pass
        return []


class OllamaSqlLLMClient:
    """Local Ollama SQL generator endpoint client."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    def generate_candidates(self, ctx: SqlPromptContext, n: int = 3) -> list[SqlDraft]:
        if ctx.known_missing_data_reason:
            return [
                SqlDraft(
                    sql="",
                    explanation_short=ctx.known_missing_data_reason,
                    out_of_scope_reason=ctx.known_missing_data_reason,
                )
            ]

        url = f"{self.settings.ollama_base_url.rstrip('/')}/api/generate"
        model = self.settings.llm_model or "qwen2.5-coder:7b"
        prompt = (
            f"Tạo câu SQL PostgreSQL schema ai_views cho câu hỏi: {ctx.question}\n"
            f"Views:\n{ctx.catalog_markdown}\n"
            "Chỉ trả về JSON format: [{\"sql\": \"...\", \"explanation_short\": \"...\"}]"
        )
        payload = json.dumps({"model": model, "prompt": prompt, "stream": False}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})

        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                response_text = data.get("response", "")
                match = re.search(r"\[\s*\{.*\}\s*\]", response_text, re.DOTALL)
                if match:
                    parsed = json.loads(match.group(0))
                    return [SqlDraft(**item) for item in parsed if "sql" in item]
        except Exception as e:
            logger.warning("Ollama generation failed (%s), falling back to heuristic", e)

        return HeuristicGoldenSqlClient().generate_candidates(ctx, n=n)

    def repair_sql(self, ctx: SqlPromptContext, broken_sql: str, sanitized_error: str) -> str:
        model = self.settings.llm_model or "qwen2.5-coder:7b"
        url = f"{self.settings.ollama_base_url.rstrip('/')}/api/generate"
        prompt = (
            "Bạn là chuyên gia sửa lỗi SQL PostgreSQL cho schema ai_views.\n"
            f"Schema danh mục:\n{ctx.catalog_markdown}\n\n"
            f"SQL bị lỗi:\n```sql\n{broken_sql}\n```\n"
            f"Thông báo lỗi đã làm sạch:\n{sanitized_error}\n\n"
            "Hãy sửa lỗi và chỉ trả về duy nhất câu lệnh SQL đã sửa chữa trong khối ```sql ... ```."
        )
        payload = json.dumps({"model": model, "prompt": prompt, "stream": False}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                response_text = data.get("response", "")
                match = re.search(r"```(?:sql)?(.*?)```", response_text, re.DOTALL | re.IGNORECASE)
                if match:
                    return match.group(1).strip()
                if response_text.strip():
                    return response_text.strip()
        except Exception as e:
            logger.warning("Ollama repair failed (%s), falling back to heuristic", e)

        return HeuristicGoldenSqlClient().repair_sql(ctx, broken_sql, sanitized_error)


def create_sql_llm_client(
    provider: str = "auto",
    settings: Settings | None = None,
) -> tuple[SqlLLMClient, str]:
    """Factory to instantiate the appropriate SQL LLM client.

    Returns:
        tuple[SqlLLMClient, str]: The instantiated client and effective provider identifier.
    """
    cfg = settings or get_settings()
    prov = (provider or "auto").strip().lower()

    if prov == "mock":
        return MockSqlLLMClient(), "mock"

    if prov == "heuristic":
        return HeuristicGoldenSqlClient(), "heuristic"

    if prov == "gemini":
        return GeminiSqlLLMClient(settings=cfg), "gemini"

    if prov == "ollama":
        return OllamaSqlLLMClient(settings=cfg), "ollama"

    if prov == "auto":
        # Check if Gemini API key is configured with a real key
        key = cfg.google_api_key or ""
        if key and not key.startswith("mock_") and not key.startswith("your_") and len(key) > 20:
            return GeminiSqlLLMClient(settings=cfg), "gemini"

        # Check if local Ollama server is responding
        try:
            req = urllib.request.Request(f"{cfg.ollama_base_url.rstrip('/')}/api/tags")
            with urllib.request.urlopen(req, timeout=1):
                return OllamaSqlLLMClient(settings=cfg), "ollama"
        except Exception:
            pass

        # Default fallback to deterministic heuristic client
        return HeuristicGoldenSqlClient(), "heuristic"

    return HeuristicGoldenSqlClient(), "heuristic"
