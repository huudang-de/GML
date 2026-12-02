"""Unit tests for Task 4: Synthesizer, Figure Provenance Verification, and Analytical Graph.

Specifications:
- TC-T3-13: Synthesizer typed Answer output & strict Figure provenance checking
- M-08 = 0%: Block hallucinated summary numbers, fall back to deterministic summary
- Review Focus #2: LangGraph node isolation without InvalidUpdateError in parallel branches
"""

from datetime import date
from decimal import Decimal
import json
from typing import Any
import pytest

from app.agents.explainer import run_explainer
from app.agents.models import Answer, Figure
from app.agents.synthesizer import (
    create_clarify_node,
    create_synthesize_node,
    run_synthesizer,
    verify_figure_provenance,
)
from app.orchestration.graph import (
    build_analytical_graph,
    classify_intent_heuristic,
)
from app.orchestration.state import ChatState


class MockTextLLMClient:
    """Mock Text LLM Client returning fixed text or ungrounded numbers for testing."""

    def __init__(self, response_text: str):
        self.response_text = response_text
        self.call_count = 0

    def generate_text(self, system_prompt: str, user_prompt: str) -> str:
        self.call_count += 1
        return self.response_text


def test_tc_t3_13_synthesizer_typed_answer_and_figure_provenance():
    """TC-T3-13: Synthesizer outputs valid Answer.

    Every Figure.source_query_id MUST exist in execution logs.
    Fake query IDs (e.g. 'sql-fake999') are stripped and 'UNVERIFIED_FIGURE_STRIPPED'
    added to warnings.
    """
    valid_query_id = "sql-valid123"
    state: ChatState = {
        "request_id": "req-tc-t3-13",
        "data_profile": "real",
        "sql": {
            "sql": "SELECT du_no_ngan_han FROM ai_views.ai_v_no_vay",
            "columns": ["du_no_ngan_han"],
            "rows": [{"du_no_ngan_han": 236065233815.0}],
            "row_count": 1,
            "status": "ok",
            "confidence": 0.92,
            "source_query_id": valid_query_id,
        },
        "kpi_keys": ["du_no_ngan_han"],
        "warnings": [],
        "errors": [],
        "trace": [],
    }

    answer, warnings = run_synthesizer(state)

    # 1. Answer validates against Pydantic schema
    validated = Answer.model_validate(answer.model_dump())
    assert isinstance(validated, Answer)
    assert validated.request_id == "req-tc-t3-13"
    assert validated.confidence == 0.92
    assert len(validated.figures) >= 1

    # 2. All figures have valid source_query_id
    for fig in validated.figures:
        assert fig.source_query_id == valid_query_id

    # 3. Direct verification of verify_figure_provenance with fake query ID
    figures = [
        Figure(
            name="Dư nợ ngắn hạn hợp lệ",
            value=236065233815.0,
            unit="VNĐ",
            as_of=date(2026, 7, 31),
            source_query_id=valid_query_id,
        ),
        Figure(
            name="Dư nợ giả mạo",
            value=999999999999.0,
            unit="VNĐ",
            as_of=date(2026, 7, 31),
            source_query_id="sql-fake999",
        ),
    ]

    verified_figs, prov_warnings = verify_figure_provenance(
        figures=figures,
        valid_query_ids={valid_query_id},
    )

    assert len(verified_figs) == 1
    assert verified_figs[0].source_query_id == valid_query_id
    assert "UNVERIFIED_FIGURE_STRIPPED" in prov_warnings


def test_synthesizer_blocks_ungrounded_summary_numbers_m08_zero():
    """M-08 = 0%: Synthesizer blocks hallucinated numbers in LLM summary.

    When LLM hallucinates '999 tỷ VNĐ' while the true figure is ~236.07 tỷ VNĐ,
    Synthesizer tags 'UNGROUNDED_NUMBER' in warnings and replaces summary with
    deterministic summary that does not contain '999'.
    """
    hallucinating_client = MockTextLLMClient(
        "Theo số liệu mới nhất, dư nợ đạt 999 tỷ VNĐ và vượt hạn mức."
    )
    state: ChatState = {
        "request_id": "req-m08-gate",
        "data_profile": "real",
        "sql": {
            "sql": "SELECT du_no_ngan_han FROM ai_views.ai_v_no_vay",
            "columns": ["du_no_ngan_han"],
            "rows": [{"du_no_ngan_han": 236065233815.0}],
            "row_count": 1,
            "status": "ok",
            "confidence": 0.90,
            "source_query_id": "sql-m08-test",
        },
        "kpi_keys": ["du_no_ngan_han"],
        "warnings": [],
        "errors": [],
        "trace": [],
    }

    answer, warnings = run_synthesizer(state, llm_client=hallucinating_client)

    assert "UNGROUNDED_NUMBER" in answer.warnings
    assert "999" not in answer.summary
    assert "236" in answer.summary or "dư nợ" in answer.summary.lower()
    # Real data cutoff date check
    assert "31/07/2026" in answer.summary


def test_parallel_both_and_explain_trend_supersteps_no_invalid_update_error(tmp_path):
    """Review Focus #2: LangGraph node isolation in parallel execution.

    Runs build_analytical_graph with intent='both' on a question with
    kpi_keys=['ty_le_su_dung_han_muc'].
    Execution path:
      START -> guard_input -> resolve_context -> classify_intent
      -> [sql_lookup || rag_lookup] -> join
      -> [explain || trend] -> advise -> confidence_gate -> synthesize
      -> guard_output -> END.
    Must not raise InvalidUpdateError, and final state['answer'] must contain
    valid figures, sources, explanation, trend, and advice.
    """
    def mock_sql(state: ChatState) -> dict[str, Any]:
        return {
            "sql": {
                "sql": "SELECT 0.9182 AS ty_le_su_dung_han_muc",
                "columns": ["ty_le_su_dung_han_muc"],
                "rows": [{"ty_le_su_dung_han_muc": 0.9182}],
                "row_count": 1,
                "status": "ok",
                "confidence": 0.92,
                "source_query_id": "sql-mock-both",
                "latency_ms": 15.0,
            },
            "kpi_keys": ["ty_le_su_dung_han_muc"],
            "warnings": [],
            "trace": [{"node": "sql_lookup", "status": "ok"}],
        }

    def mock_rag(state: ChatState) -> dict[str, Any]:
        return {
            "rag": {
                "chunks": [{"source": "guide_dashboard1.md", "content": "Tỷ lệ sử dụng hạn mức vượt 90%"}],
                "sources": [
                    {
                        "citation_id": 1,
                        "source": "guide_dashboard1.md",
                        "heading_path": "Dashboard 1 > Thẻ KPI",
                        "snippet": "Tỷ lệ sử dụng hạn mức vượt 90%",
                        "score": 0.88,
                    }
                ],
                "answer_text": "Theo quy định Dashboard 1, khi tỷ lệ sử dụng hạn mức vượt 90% cần cảnh báo.",
                "grounding_ok": True,
                "latency_ms": 20.0,
            },
            "warnings": [],
            "trace": [{"node": "rag_lookup", "grounding_ok": True}],
        }

    graph = build_analytical_graph(
        node_overrides={
            "sql_lookup": mock_sql,
            "rag_lookup": mock_rag,
        }
    )

    initial_state: ChatState = {
        "request_id": "req-parallel-test",
        "user": {"id": "u1", "role": "ceo"},
        "session_id": "sess-parallel-01",
        "query": "Tỷ lệ sử dụng hạn mức hiện tại là bao nhiêu và vượt ngưỡng an toàn thì quy định xử lý thế nào?",
        "intent": "both",
        "data_profile": "real",
        "warnings": [],
        "errors": [],
        "trace": [],
    }

    final_state = graph.invoke(initial_state)

    # Assert no crash and full state propagation
    assert "answer" in final_state
    answer_dict = final_state["answer"]
    validated = Answer.model_validate(answer_dict)
    assert validated.request_id == "req-parallel-test"
    assert len(validated.figures) >= 1
    assert len(validated.sources) >= 1
    assert validated.explanation is not None
    assert validated.advice is not None


def test_classify_intent_heuristic_rules():
    """Test deterministic intent classification rules for Phase 3."""
    # 1. Blocked
    assert classify_intent_heuristic("INSERT INTO users VALUES ('x')") == "blocked"
    assert classify_intent_heuristic("xoá dữ liệu bảng fact_cashflow") == "blocked"

    # 2. Both (why / regulations along with numbers)
    assert classify_intent_heuristic("Vì sao đang vay đắt mà gửi rẻ?") == "both"
    assert classify_intent_heuristic("Hạn mức bao nhiêu và quy định xử lý thế nào?") == "both"

    # 3. RAG only (formula, definition, procedure)
    assert classify_intent_heuristic("Công thức tính hệ số LTV là gì?") == "rag_only"
    assert classify_intent_heuristic("Quy trình phê duyệt tín dụng ngân hàng?") == "rag_only"

    # 4. Default to sql_only
    assert classify_intent_heuristic("Dư nợ ngắn hạn hiện tại là bao nhiêu?") == "sql_only"


def test_synthesizer_multirow_top_n_populates_table_and_passes_grounding():
    """Task 3: Multi-row Top-N inventory populates answer.table with JSON-safe primitives,
    formats Vietnamese ranking summary, and passes M-08 numerical grounding.
    """
    state: ChatState = {
        "request_id": "req-topn-inv",
        "data_profile": "real",
        "sql": {
            "sql": (
                "SELECT product_code, product_name, as_of_date, unit, "
                "SUM(quantity) AS quantity, SUM(total_value) AS total_value "
                "FROM ai_views.ai_v_ton_kho WHERE record_type = 'balance' "
                "GROUP BY product_code, product_name, as_of_date, unit "
                "ORDER BY total_value DESC NULLS LAST LIMIT 10"
            ),
            "columns": ["product_code", "product_name", "as_of_date", "unit", "quantity", "total_value"],
            "rows": [
                {
                    "product_code": "MDF-18",
                    "product_name": "Ván MDF 18mm",
                    "as_of_date": date(2026, 7, 31),
                    "unit": "Tấm",
                    "quantity": Decimal("1200"),
                    "total_value": Decimal("5400000000"),
                },
                {
                    "product_code": "MFC-18",
                    "product_name": "Ván MFC 18mm",
                    "as_of_date": date(2026, 7, 31),
                    "unit": "Tấm",
                    "quantity": Decimal("850"),
                    "total_value": Decimal("3200000000"),
                },
                {
                    "product_code": "GGT-15",
                    "product_name": "Gỗ ghép thanh 15mm",
                    "as_of_date": date(2026, 7, 31),
                    "unit": "Tấm",
                    "quantity": Decimal("400"),
                    "total_value": Decimal("1500000000"),
                },
            ],
            "row_count": 3,
            "status": "ok",
            "confidence": 0.90,
            "source_query_id": "sql-topn-01",
        },
        "kpi_keys": [],
        "warnings": [],
        "errors": [],
        "trace": [],
    }

    # Test deterministic synthesis
    answer, warnings = run_synthesizer(state)
    assert len(answer.table) == 3
    # Verify JSON-safe primitives (Decimal -> float, date -> str)
    json.dumps(answer.table)
    assert isinstance(answer.table[0]["total_value"], float)
    assert answer.table[0]["total_value"] == 5400000000.0
    assert answer.table[0]["as_of_date"] == "2026-07-31"

    # Verify summary lists top items & row count
    assert "3 dòng" in answer.summary
    assert "Ván MDF 18mm" in answer.summary
    assert "Ván MFC 18mm" in answer.summary
    assert "Gỗ ghép thanh 15mm" in answer.summary
    assert "31/07/2026" in answer.summary

    # Verify top-row figures have distinct entity labels
    assert len(answer.figures) >= 1
    assert any("Ván MDF 18mm" in fig.name for fig in answer.figures)

    # Verify M-08 grounding with an LLM client citing Decimal-sourced values
    grounded_llm = MockTextLLMClient(
        "Kết quả gồm 3 dòng: 1. Ván MDF 18mm đạt 5,40 tỷ VNĐ; 2. Ván MFC 18mm đạt 3,20 tỷ VNĐ."
    )
    llm_answer, llm_warnings = run_synthesizer(state, llm_client=grounded_llm)
    assert "UNGROUNDED_NUMBER" not in llm_warnings
    assert "UNGROUNDED_NUMBER" not in llm_answer.warnings
    assert "5,40 tỷ" in llm_answer.summary


def test_synthesizer_single_row_leaves_table_empty():
    """Task 3: Single-row scalar input keeps answer.table == [] and existing summary format."""
    state: ChatState = {
        "request_id": "req-scalar-01",
        "data_profile": "real",
        "sql": {
            "sql": "SELECT du_no_ngan_han FROM ai_views.ai_v_no_vay",
            "columns": ["du_no_ngan_han"],
            "rows": [{"du_no_ngan_han": 236065233815.0}],
            "row_count": 1,
            "status": "ok",
            "confidence": 0.95,
            "source_query_id": "sql-scalar-01",
        },
        "kpi_keys": ["du_no_ngan_han"],
        "warnings": [],
        "errors": [],
        "trace": [],
    }

    answer, _ = run_synthesizer(state)
    assert answer.table == []
    assert "31/07/2026" in answer.summary
    assert "Dư nợ ngắn hạn" in answer.summary


def test_explainer_multirow_breakdown_describes_dimension():
    """Task 3: Explainer describes breakdown/ranking dimension for GROUP BY multi-row results."""
    sql_state = {
        "sql": (
            "SELECT product_code, product_name, SUM(total_value) AS total_value "
            "FROM ai_views.ai_v_ton_kho WHERE record_type = 'balance' "
            "GROUP BY product_code, product_name ORDER BY total_value DESC LIMIT 10"
        ),
        "rows": [
            {"product_code": "MDF-18", "product_name": "Ván MDF 18mm", "total_value": Decimal("5400000000")},
            {"product_code": "MFC-18", "product_name": "Ván MFC 18mm", "total_value": Decimal("3200000000")},
        ],
        "source_query_id": "sql-exp-01",
    }
    explanation, warnings = run_explainer(kpi_keys=["gia_tri_hang_ton_kho"], sql_state=sql_state)
    assert explanation is not None
    assert "theo mã hàng / sản phẩm" in explanation.narrative
    assert "2 dòng" in explanation.narrative
    assert "UNGROUNDED_NUMBER" not in warnings


def test_explainer_picks_kpi_metric_column_over_preceding_count():
    """Fix Wave: sku_count/quantity before total_value must not be formatted as VNĐ."""
    sql_state = {
        "sql": (
            "SELECT warehouse_code, warehouse_name, COUNT(DISTINCT product_code) AS sku_count, "
            "SUM(quantity) AS quantity, SUM(total_value) AS total_value "
            "FROM ai_views.ai_v_ton_kho WHERE record_type = 'balance' "
            "GROUP BY warehouse_code, warehouse_name ORDER BY total_value DESC LIMIT 10"
        ),
        "rows": [
            {
                "warehouse_code": "KHO-HY",
                "warehouse_name": "Kho Hưng Yên",
                "sku_count": 42,
                "quantity": Decimal("1000"),
                "total_value": Decimal("12500000000"),
            },
            {
                "warehouse_code": "KHO-BD",
                "warehouse_name": "Kho Bình Dương",
                "sku_count": 30,
                "quantity": Decimal("700"),
                "total_value": Decimal("8500000000"),
            },
        ],
        "source_query_id": "sql-exp-02",
    }
    explanation, warnings = run_explainer(kpi_keys=["gia_tri_hang_ton_kho"], sql_state=sql_state)
    assert explanation is not None
    assert "42 VNĐ" not in explanation.narrative
    assert "12,50" in explanation.narrative or "12.500.000.000" in explanation.narrative
    assert "UNGROUNDED_NUMBER" not in warnings


class _FakeResult:
    """Minimal SQLAlchemy-like cursor result for mocked Engine tests."""

    def __init__(self, columns: list[str], rows: list[tuple[Any, ...]]):
        self._columns = columns
        self._rows = rows
        self.returns_rows = True

    def keys(self) -> list[str]:
        return self._columns

    def fetchmany(self, n: int) -> list[tuple[Any, ...]]:
        return self._rows[:n]

    def fetchall(self) -> list[Any]:
        return self._rows


class _FakeRowObj:
    """Attribute-accessible row object mimicking SQLAlchemy Row for app.alert_event."""

    def __init__(self, **kwargs: Any):
        for k, v in kwargs.items():
            setattr(self, k, v)


class _FakeConn:
    def __init__(self, handler):
        self._handler = handler

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, stmt, params=None):
        sql_text = str(getattr(stmt, "text", stmt))
        return self._handler(sql_text)


class _FakeEngine:
    def __init__(self, handler):
        self._handler = handler

    def connect(self):
        return _FakeConn(self._handler)


def _build_mock_ro_engine(overrides: dict[str, float] | None = None) -> _FakeEngine:
    """Create a deterministic fake read-only engine returning UAT-like values for Golden SQL."""
    vals = {
        "ty_le_su_dung_han_muc": 0.9181846724271186,  # >= 0.90 -> nghiem_trong
        "ltv_ratio": 0.76,                             # >= 0.75 -> canh_bao
        "ty_le_no_tren_tong_nguon_von": 0.6358,        # >= 0.60 -> canh_bao
        "vong_quay_hang_ton_kho": 2.5,                 # normal
        "ty_le_ton_kho_tren_doanh_thu": 4.5564,        # > 4.0 -> nghiem_trong (ai_v_ton_kho + ai_v_bctc)
        "vong_quay_phai_thu_nam": 2277.0,              # normal
        "vong_quay_phai_thu_hien_tai": 2.06,           # normal
        "tien_va_tuong_duong_tien": 91975348608.0,     # normal
        "lai_suat_tien_gui_binh_quan": 0.0499,         # normal
        "dong_tien_rong": 74624863959.0,               # normal
    }
    if overrides:
        vals.update(overrides)

    def handler(sql_text: str) -> _FakeResult:
        s = sql_text.lower()
        if "principal_balance" in s and "granted_limit" in s:
            return _FakeResult(["val"], [(vals["ty_le_su_dung_han_muc"],)])
        if "appraised_value" in s:
            return _FakeResult(["val"], [(vals["ltv_ratio"],)])
        if "b01-dn_300" in s:
            return _FakeResult(["val"], [(vals["ty_le_no_tren_tong_nguon_von"],)])
        if "b02-dn_11" in s:
            return _FakeResult(["val"], [(vals["vong_quay_hang_ton_kho"],)])
        if "b02-dn_10" in s and "ai_v_ton_kho" in s:
            return _FakeResult(["val"], [(vals["ty_le_ton_kho_tren_doanh_thu"],)])
        if "b02-dn_10" in s and "avg(ending_debit_balance)" in s:
            return _FakeResult(["val"], [(vals["vong_quay_phai_thu_nam"],)])
        if "b02-dn_10" in s and "sum(ending_debit_balance)" in s:
            return _FakeResult(["val"], [(vals["vong_quay_phai_thu_hien_tai"],)])
        if "b01-dn_110" in s:
            return _FakeResult(["val"], [(vals["tien_va_tuong_duong_tien"],)])
        if "interest_rate" in s:
            return _FakeResult(["val"], [(vals["lai_suat_tien_gui_binh_quan"],)])
        if "debit_amount - credit_amount" in s:
            return _FakeResult(["val"], [(vals["dong_tien_rong"],)])
        return _FakeResult(["val"], [(None,)])

    return _FakeEngine(handler)


def test_live_alert_triage_and_abstention_modes_in_analytical_graph(monkeypatch):
    """Task 2: End-to-end alert_triage (RBAC + live threshold scan) and abstention in analytical graph."""
    import db.apply_db as apply_db
    from app.orchestration.graph import build_analytical_graph

    fake_ro = _build_mock_ro_engine()
    fake_app = _FakeEngine(lambda _sql: _FakeResult([], []))
    monkeypatch.setattr(apply_db, "get_ro_engine", lambda *a, **kw: fake_ro)
    monkeypatch.setattr(apply_db, "get_app_engine", lambda *a, **kw: fake_app)

    graph = build_analytical_graph()

    # Mode 1: CEO asking critical alerts -> alert_triage with ty_le_su_dung_han_muc (>= 90%), NOT dong_tien_ra!
    res_ceo = graph.invoke({
        "request_id": "req-alert-ceo",
        "user": {"id": "usr_ceo", "role": "ceo"},
        "session_id": "s-alert",
        "query": "Những chỉ số nào đang có cảnh báo nghiêm trọng?",
        "data_profile": "real",
    })
    ans_ceo = res_ceo["answer"]
    assert ans_ceo["response_mode"] == "alert_triage"
    assert ans_ceo["trend"] is None
    triage_keys = [row["kpi_key"] for row in ans_ceo["table"]]
    assert "ty_le_su_dung_han_muc" in triage_keys
    assert "dong_tien_ra" not in triage_keys
    # Severity filter: canh_bao KPIs (ltv_ratio=0.76, debt/equity=0.6358) excluded on critical query
    assert "ltv_ratio" not in triage_keys
    assert "ty_le_no_tren_tong_nguon_von" not in triage_keys
    # Table columns & advice populated
    for row in ans_ceo["table"]:
        assert {"kpi_key", "ten_chi_so", "gia_tri", "don_vi", "nguong_vi_pham", "muc_do", "tham_quyen"} <= set(row.keys())
        assert row["muc_do"] == "nghiem_trong"
    assert any(a["kpi_key"] == "ty_le_su_dung_han_muc" and len(a["actions"]) > 0 for a in ans_ceo["advice"])

    # RBAC check: quan_ly_kho must NEVER see financial alerts (ty_le_su_dung_han_muc)
    res_kho = graph.invoke({
        "request_id": "req-alert-kho",
        "user": {"id": "usr_kho", "role": "quan_ly_kho"},
        "session_id": "s-alert-kho",
        "query": "Những chỉ số nào đang có cảnh báo nghiêm trọng?",
        "data_profile": "real",
    })
    kho_keys = [row["kpi_key"] for row in res_kho["answer"]["table"]]
    assert "ty_le_su_dung_han_muc" not in kho_keys
    assert kho_keys == []

    # Mode 5: Unsupported breakdown -> abstention with clean copy & suggested_questions
    res_abs = graph.invoke({
        "request_id": "req-abs",
        "user": {"id": "usr_ceo", "role": "ceo"},
        "session_id": "s-abs",
        "query": "Top 10 nhân viên kinh doanh có doanh số cao nhất",
        "data_profile": "real",
    })
    ans_abs = res_abs["answer"]
    assert ans_abs["response_mode"] == "abstention"
    assert "ABSTAIN_UNSUPPORTED_BREAKDOWN" not in ans_abs["summary"]
    assert len(ans_abs["suggested_questions"]) >= 2


def test_alert_summary_severity_filtering_dedup_and_rbac_on_db_rows():
    """Review Focus #2 & #3: Severity filtering, DB+live dedup preferring nghiem_trong, and RBAC on DB rows."""
    from app.orchestration.graph import create_alert_summary_node

    db_rows = [
        # Duplicate kpi_key with lower severity than live scan -> live nghiem_trong must win
        _FakeRowObj(
            id=1,
            rule_id="AL-001",
            kpi_key="ty_le_su_dung_han_muc",
            severity="canh_bao",
            message="Cảnh báo hạn mức cũ",
            value=0.72,
            threshold=">= 0.70",
        ),
        # DB-only critical alert on financial KPI (must be hidden from quan_ly_kho)
        _FakeRowObj(
            id=2,
            rule_id="AL-002",
            kpi_key="dong_tien_rong",
            severity="canh_bao",
            message="Dòng tiền ròng âm nhẹ",
            value=-500000000.0,
            threshold="< 0",
        ),
    ]
    fake_app = _FakeEngine(lambda _sql: _FakeResult(["id"], db_rows))
    fake_ro = _build_mock_ro_engine()
    node = create_alert_summary_node(app_engine=fake_app, ro_engine=fake_ro)

    # 1. General open-alerts query returns both nghiem_trong and canh_bao, deduplicated by kpi_key
    res_all = node({
        "user": {"id": "u1", "role": "ceo"},
        "query": "Có cảnh báo nào đang mở?",
        "data_profile": "real",
    })
    alerts_all = res_all["alerts"]
    by_key = {a["kpi_key"]: a for a in alerts_all}
    assert len(alerts_all) == len(by_key), "Alerts must be deduplicated by kpi_key"
    assert by_key["ty_le_su_dung_han_muc"]["severity"] == "nghiem_trong"
    assert by_key["ltv_ratio"]["severity"] == "canh_bao"
    assert by_key["dong_tien_rong"]["severity"] == "canh_bao"

    # 2. Critical-only query filters out canh_bao
    res_crit = node({
        "user": {"id": "u1", "role": "ceo"},
        "query": "Những chỉ số nào đang có cảnh báo nghiêm trọng?",
        "data_profile": "real",
    })
    crit_severities = {a["severity"] for a in res_crit["alerts"]}
    assert crit_severities == {"nghiem_trong"}
    assert "ltv_ratio" not in {a["kpi_key"] for a in res_crit["alerts"]}

    # 3. Query with 'tất cả' + 'nghiêm trọng' keeps both severities
    res_both = node({
        "user": {"id": "u1", "role": "ceo"},
        "query": "Hiển thị tất cả cảnh báo nghiêm trọng và cảnh báo",
        "data_profile": "real",
    })
    assert {"nghiem_trong", "canh_bao"} <= {a["severity"] for a in res_both["alerts"]}

    # 4. RBAC: quan_ly_kho sees 0 financial alerts even when app.alert_event has financial rows
    res_kho = node({
        "user": {"id": "u2", "role": "quan_ly_kho"},
        "query": "Có cảnh báo nào đang mở?",
        "data_profile": "real",
    })
    assert res_kho["alerts"] == []

    # 5. RBAC: ke_toan_truong sees financial alerts but never ai_v_ton_kho alerts
    res_ktt = node({
        "user": {"id": "u3", "role": "ke_toan_truong"},
        "query": "Có cảnh báo nào đang mở?",
        "data_profile": "real",
    })
    ktt_keys = {a["kpi_key"] for a in res_ktt["alerts"]}
    assert "ty_le_su_dung_han_muc" in ktt_keys
    assert "ty_le_ton_kho_tren_doanh_thu" not in ktt_keys
    assert "vong_quay_hang_ton_kho" not in ktt_keys


def test_alert_summary_node_handles_db_errors_gracefully():
    """create_alert_summary_node must not crash if app_engine or ro_engine fails."""
    from app.orchestration.graph import create_alert_summary_node

    def broken_handler(_sql: str):
        raise RuntimeError("PostgreSQL connection refused")

    broken_engine = _FakeEngine(broken_handler)
    working_ro = _build_mock_ro_engine()

    # app_engine fails -> live scan on ro_engine still succeeds
    node_app_down = create_alert_summary_node(app_engine=broken_engine, ro_engine=working_ro)
    res1 = node_app_down({"user": {"id": "u1", "role": "ceo"}, "query": "Có cảnh báo nào đang mở?", "data_profile": "real"})
    assert any(a["kpi_key"] == "ty_le_su_dung_han_muc" for a in res1["alerts"])

    # Both engines fail -> returns empty alerts gracefully without raising
    node_all_down = create_alert_summary_node(app_engine=broken_engine, ro_engine=broken_engine)
    res2 = node_all_down({"user": {"id": "u1", "role": "ceo"}, "query": "Có cảnh báo nào đang mở?", "data_profile": "real"})
    assert res2["alerts"] == []


def test_synthesizer_five_modes_and_clarify_abstention():
    """Verify all 5 ResponseModes in run_synthesizer and create_clarify_node (Review Focus #5)."""
    # 1. scalar_fact still populates trend and advice when available
    scalar_state: ChatState = {
        "request_id": "req-scalar-mode",
        "response_mode": "scalar_fact",
        "data_profile": "real",
        "sql": {
            "sql": "SELECT 236065233815.0 AS du_no_ngan_han",
            "columns": ["du_no_ngan_han"],
            "rows": [{"du_no_ngan_han": 236065233815.0}],
            "row_count": 1,
            "status": "ok",
            "confidence": 0.95,
            "source_query_id": "sql-scalar-mode",
        },
        "kpi_keys": ["du_no_ngan_han"],
        "trend": {
            "kpi_key": "du_no_ngan_han",
            "data_coverage": 6,
            "series": [{"period": "2026-07", "value": 236065233815.0}],
            "source_query_id": "sql-scalar-mode",
        },
        "advice": [
            {
                "kpi_key": "ty_le_su_dung_han_muc",
                "level": "nghiem_trong",
                "actions": ["Báo cáo ngay CEO."],
                "authority_role": "ceo",
                "disclaimer": "Gợi ý tham khảo từ quy tắc nghiệp vụ, cần người có thẩm quyền quyết định",
            }
        ],
    }
    ans_scalar, _ = run_synthesizer(scalar_state)
    assert ans_scalar.response_mode == "scalar_fact"
    assert ans_scalar.trend is not None
    assert len(ans_scalar.advice) == 1

    # 2. ranking_table automatically set when len(table_rows) > 1
    ranking_state: ChatState = {
        "request_id": "req-rank-mode",
        "data_profile": "real",
        "sql": {
            "sql": "SELECT product_name, total_value FROM ai_views.ai_v_ton_kho",
            "columns": ["product_name", "total_value"],
            "rows": [
                {"product_name": "Ván A", "total_value": 5000000000.0},
                {"product_name": "Ván B", "total_value": 3000000000.0},
            ],
            "row_count": 2,
            "status": "ok",
            "confidence": 0.9,
            "source_query_id": "sql-rank-mode",
        },
    }
    ans_rank, _ = run_synthesizer(ranking_state)
    assert ans_rank.response_mode == "ranking_table"
    assert len(ans_rank.table) == 2

    # 3. blocked intent -> abstention with role suggested_questions
    blocked_state: ChatState = {
        "request_id": "req-blocked-mode",
        "user": {"id": "u-ktt", "role": "ke_toan_truong"},
        "intent": "blocked",
        "errors": ["Truy vấn bị từ chối do vượt quyền."],
    }
    ans_blocked, _ = run_synthesizer(blocked_state)
    assert ans_blocked.response_mode == "abstention"
    assert len(ans_blocked.suggested_questions) >= 2

    # 4. clarify_node -> abstention, clean Vietnamese message (no ABSTAIN_* prefix), role suggested_questions
    clarify = create_clarify_node()
    res_clarify = clarify({
        "request_id": "req-clarify-abs",
        "user": {"id": "u-kho", "role": "quan_ly_kho"},
        "errors": ["ABSTAIN_UNSUPPORTED_BREAKDOWN: Top 10 nhân viên kinh doanh"],
        "warnings": [],
    })
    ans_clarify = res_clarify["answer"]
    assert ans_clarify["response_mode"] == "abstention"
    assert "ABSTAIN_UNSUPPORTED_BREAKDOWN" not in ans_clarify["summary"]
    assert len(ans_clarify["suggested_questions"]) >= 2
    assert any("tồn kho" in q.lower() or "mã sản phẩm" in q.lower() for q in ans_clarify["suggested_questions"])
