"""End-to-End Integration Suite Across All 5 Adaptive Response Modes (/v1/chat).

Covers:
1. Mode 1 (alert_triage): Live RBAC-filtered alert triage + critical filter + CEO vs quan_ly_kho isolation.
2. Mode 2 (scalar_fact): Point-value KPI query via /v1/chat returning non-empty Answer.figures.
3. Mode 3 (ranking_table): Top-N inventory breakdown via /v1/chat returning 10 rows, no trend/explanation.
4. Mode 4 (kpi_deep_dive): Trend & advice analysis via /v1/chat returning trend.related_kpis and advice.
5. Mode 5 (abstention): Unsupported breakdown via /v1/chat returning abstention + role suggested_questions.

Automatically uses deterministic fake SQLAlchemy engines when PostgreSQL (localhost:5432)
is unreachable, and exercises the live database directly when PostgreSQL is running.
"""

from contextlib import contextmanager
import socket
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.api.deps import reset_kpi_cache, reset_rate_limiter
from app.api.main import create_app
import app.api.routers.chat as chat_router
from app.agents import sql_agent, trend_agent
from app.core.config import Settings, get_settings
from app.memory import session_store as session_store_mod
from app.orchestration.graph import build_analytical_graph
from app.sql import executor as sql_executor
from app.sql.generator import HeuristicGoldenSqlClient
import db.apply_db as apply_db


def _is_postgres_available(host: str = "127.0.0.1", port: int = 5432, timeout: float = 0.4) -> bool:
    """Return True if PostgreSQL TCP socket accepts connections locally."""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


class _FakeResult:
    """Minimal SQLAlchemy Result stand-in supporting keys, fetchmany, fetchall, fetchone, and scalar."""

    def __init__(self, columns: list[str], rows: list[tuple[Any, ...]]) -> None:
        self._columns = columns
        self._rows = rows
        self.returns_rows = len(columns) > 0

    def keys(self) -> list[str]:
        return list(self._columns)

    def fetchmany(self, n: int) -> list[tuple[Any, ...]]:
        return list(self._rows[:n])

    def fetchall(self) -> list[tuple[Any, ...]]:
        return list(self._rows)

    def fetchone(self) -> tuple[Any, ...] | None:
        return self._rows[0] if self._rows else None

    def scalar(self) -> Any:
        if not self._rows or not self._rows[0]:
            return None
        return self._rows[0][0]


class _FakeConn:
    """Minimal SQLAlchemy Connection stand-in routing SQL text to a handler."""

    def __init__(self, handler) -> None:
        self._handler = handler

    def execute(self, stmt: Any, params: dict[str, Any] | None = None) -> _FakeResult:
        sql_text = stmt.text if hasattr(stmt, "text") else str(stmt)
        return self._handler(sql_text, params)


class _FakeEngine:
    """Minimal SQLAlchemy Engine stand-in supporting connect() and begin() context managers."""

    def __init__(self, handler) -> None:
        self._handler = handler

    @contextmanager
    def connect(self):
        yield _FakeConn(self._handler)

    @contextmanager
    def begin(self):
        yield _FakeConn(self._handler)


def _build_mock_app_engine() -> _FakeEngine:
    """Create a deterministic fake app/iam engine for chat_turn, SessionStore, audit_log, and alert_event."""

    def handler(sql_text: str, _params: dict[str, Any] | None = None) -> _FakeResult:
        s = sql_text.lower()
        if "insert into app.chat_turn" in s:
            return _FakeResult(["id"], [(1,)])
        if "from app.chat_turn" in s:
            return _FakeResult(
                [
                    "id",
                    "session_id",
                    "user_id",
                    "query",
                    "standalone_query",
                    "intent",
                    "kpi_keys",
                    "sql_query",
                    "answer",
                    "confidence",
                    "request_id",
                    "created_at",
                ],
                [],
            )
        if "from app.alert_event" in s:
            return _FakeResult(
                ["id", "rule_id", "kpi_key", "severity", "message", "value", "threshold", "created_at"],
                [],
            )
        return _FakeResult([], [])

    return _FakeEngine(handler)


def _build_mock_ro_engine() -> _FakeEngine:
    """Create a deterministic fake read-only engine returning UAT-like rows for Golden, Series, and Top-N SQL."""
    top10_inventory_rows = [
        (f"SKU-{i:03d}", f"Ván MDF Minh Long #{i}", "m3", float(1200 - i * 45), float((25 - i) * 1_000_000_000))
        for i in range(1, 11)
    ]

    credit_util_series = [
        ("2026-01", 0.72),
        ("2026-02", 0.75),
        ("2026-03", 0.78),
        ("2026-04", 0.81),
        ("2026-05", 0.85),
        ("2026-06", 0.89),
        ("2026-07", 0.9181846724271186),
    ]
    short_term_debt_series = [
        ("2026-01", 185_000_000_000.0),
        ("2026-02", 192_000_000_000.0),
        ("2026-03", 201_000_000_000.0),
        ("2026-04", 210_000_000_000.0),
        ("2026-05", 218_000_000_000.0),
        ("2026-06", 227_000_000_000.0),
        ("2026-07", 236_065_233_815.0),
    ]

    def handler(sql_text: str, _params: dict[str, Any] | None = None) -> _FakeResult:
        s = sql_text.lower()
        is_series = "to_char(" in s or "as period" in s

        # Time-series queries
        if is_series:
            if "principal_balance" in s and "granted_limit" in s:
                return _FakeResult(["period", "value"], credit_util_series)
            if "credit_balance" in s and "34111" in s:
                return _FakeResult(["period", "value"], short_term_debt_series)
            if "remaining_disbursement" in s:
                return _FakeResult(["period", "value"], [(p, 21_000_000_000.0) for p, _ in credit_util_series])
            if "b01-dn_300" in s:
                return _FakeResult(["period", "value"], [(p, 0.6358) for p, _ in credit_util_series])
            return _FakeResult(["period", "value"], [(p, 1.0) for p, _ in credit_util_series])

        # Semantic Breakdown: Top 10 inventory by value
        if "ai_v_ton_kho" in s and "product_code" in s and "product_name" in s:
            return _FakeResult(
                ["product_code", "product_name", "unit", "quantity", "total_value"],
                top10_inventory_rows,
            )

        # Scalar Golden Queries
        if "sum(credit_balance)" in s and "34111" in s:
            return _FakeResult(["sum"], [(236_065_233_815.0,)])
        if "sum(granted_limit) - sum(principal_balance)" in s:
            return _FakeResult(["val"], [(21_000_000_000.0,)])
        if "principal_balance" in s and "granted_limit" in s:
            return _FakeResult(["val"], [(0.9181846724271186,)])
        if "appraised_value" in s:
            return _FakeResult(["val"], [(0.76,)])
        if "b01-dn_300" in s:
            return _FakeResult(["val"], [(0.6358,)])
        if "b02-dn_11" in s:
            return _FakeResult(["val"], [(2.5,)])
        if "b02-dn_10" in s and "ai_v_ton_kho" in s:
            return _FakeResult(["val"], [(4.5564,)])
        if "b02-dn_10" in s and "avg(ending_debit_balance)" in s:
            return _FakeResult(["val"], [(2277.0,)])
        if "b02-dn_10" in s and "sum(ending_debit_balance)" in s:
            return _FakeResult(["val"], [(2.06,)])
        if "b01-dn_110" in s:
            return _FakeResult(["val"], [(91_975_348_608.0,)])
        if "interest_rate" in s:
            return _FakeResult(["val"], [(0.0499,)])
        if "debit_amount - credit_amount" in s:
            return _FakeResult(["val"], [(74_624_863_959.0,)])
        return _FakeResult(["val"], [(None,)])

    return _FakeEngine(handler)


@pytest.fixture(autouse=True)
def isolate_offline_and_engines(monkeypatch: pytest.MonkeyPatch):
    """Ensure deterministic offline LLM clients and mock DB engines when PostgreSQL is unavailable."""
    monkeypatch.setenv("GOOGLE_API_KEY", "mock_offline")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:1")
    get_settings.cache_clear()
    reset_rate_limiter()
    reset_kpi_cache()

    if not _is_postgres_available():
        fake_app = _build_mock_app_engine()
        fake_ro = _build_mock_ro_engine()

        monkeypatch.setattr(apply_db, "get_app_engine", lambda *a, **kw: fake_app)
        monkeypatch.setattr(apply_db, "get_iam_engine", lambda *a, **kw: fake_app)
        monkeypatch.setattr(apply_db, "get_ro_engine", lambda *a, **kw: fake_ro)

        monkeypatch.setattr(chat_router, "get_app_engine", lambda *a, **kw: fake_app)
        monkeypatch.setattr(deps, "get_app_engine", lambda *a, **kw: fake_app)
        monkeypatch.setattr(deps, "get_iam_engine", lambda *a, **kw: fake_app)
        monkeypatch.setattr(sql_agent, "get_ro_engine", lambda *a, **kw: fake_ro)
        monkeypatch.setattr(trend_agent, "get_ro_engine", lambda *a, **kw: fake_ro)
        monkeypatch.setattr(sql_executor, "get_ro_engine", lambda *a, **kw: fake_ro)
        monkeypatch.setattr(session_store_mod, "get_app_engine", lambda *a, **kw: fake_app)

    yield

    reset_rate_limiter()
    reset_kpi_cache()
    get_settings.cache_clear()


@pytest.fixture
def api_client() -> TestClient:
    """FastAPI TestClient configured for deterministic offline evaluation."""
    cfg = Settings(
        google_api_key="mock_offline",
        ollama_base_url="http://127.0.0.1:1",
    )
    app = create_app(settings=cfg)
    return TestClient(app)


def _post_chat(client: TestClient, token: str, query: str) -> dict[str, Any]:
    res = client.post(
        "/v1/chat",
        headers={"Authorization": f"Bearer {token}"},
        json={"query": query, "data_profile": "real"},
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_e2e_v1_chat_mode1_alert_triage_and_rbac(api_client: TestClient):
    """Mode 1 (alert_triage): CEO sees critical ty_le_su_dung_han_muc (not dong_tien_ra); quan_ly_kho does not."""
    query = "Những chỉ số nào đang có cảnh báo nghiêm trọng?"

    ceo_body = _post_chat(api_client, "gml-dev-token-ceo", query)
    ceo_ans = ceo_body["answer"]
    assert ceo_ans["response_mode"] == "alert_triage"
    assert ceo_ans["trend"] is None
    ceo_keys = [row["kpi_key"] for row in ceo_ans["table"]]
    assert "ty_le_su_dung_han_muc" in ceo_keys
    assert "dong_tien_ra" not in ceo_keys

    kho_body = _post_chat(api_client, "gml-dev-token-kho", query)
    kho_ans = kho_body["answer"]
    assert kho_ans["response_mode"] == "alert_triage"
    assert kho_ans["trend"] is None
    kho_keys = [row["kpi_key"] for row in kho_ans["table"]]
    assert "ty_le_su_dung_han_muc" not in kho_keys


def test_e2e_v1_chat_mode2_scalar_fact(api_client: TestClient):
    """Mode 2 (scalar_fact): Point-value query returns scalar_fact with non-empty figures."""
    body = _post_chat(
        api_client,
        "gml-dev-token-ceo",
        "Tổng dư nợ ngắn hạn tại các ngân hàng hiện tại là bao nhiêu?",
    )
    ans = body["answer"]
    assert ans["response_mode"] == "scalar_fact"
    assert len(ans["figures"]) >= 1
    assert ans["figures"][0]["value"] > 0


def test_e2e_v1_chat_mode3_ranking_table(api_client: TestClient):
    """Mode 3 (ranking_table): Top 10 inventory breakdown returns 10 rows with trend=None and explanation=None."""
    body = _post_chat(
        api_client,
        "gml-dev-token-kho",
        "Top 10 mã hàng tồn theo giá trị",
    )
    ans = body["answer"]
    assert ans["response_mode"] == "ranking_table"
    assert len(ans["table"]) == 10
    assert ans["trend"] is None
    assert ans["explanation"] is None


def test_e2e_v1_chat_mode4_kpi_deep_dive(api_client: TestClient):
    """Mode 4 (kpi_deep_dive): Trend & advice query returns populated trend.related_kpis and advice."""
    body = _post_chat(
        api_client,
        "gml-dev-token-ceo",
        "Phân tích xu hướng tỷ lệ sử dụng hạn mức tín dụng hiện nay và đề xuất xử lý?",
    )
    ans = body["answer"]
    assert ans["response_mode"] == "kpi_deep_dive"
    assert ans["trend"] is not None
    assert len(ans["trend"]["related_kpis"]) >= 1
    assert len(ans["advice"]) >= 1


def test_e2e_v1_chat_mode5_abstention(api_client: TestClient):
    """Mode 5 (abstention): Unsupported sales-rep breakdown returns abstention and non-empty suggested_questions."""
    body = _post_chat(
        api_client,
        "gml-dev-token-ceo",
        "Top 10 nhân viên kinh doanh có doanh số cao nhất",
    )
    ans = body["answer"]
    assert ans["response_mode"] == "abstention"
    assert len(ans["suggested_questions"]) >= 1
    assert ans["figures"] == []
    assert ans["table"] == []
    assert "ABSTAIN_UNSUPPORTED_BREAKDOWN" not in ans["summary"]


def test_e2e_analytical_graph_all_five_modes():
    """Verify all 5 modes directly through build_analytical_graph() with HeuristicGoldenSqlClient."""
    graph = build_analytical_graph(sql_llm_client=HeuristicGoldenSqlClient())

    # 1. alert_triage (CEO vs quan_ly_kho)
    out_alert_ceo = graph.invoke({
        "request_id": "ag-m1-ceo",
        "user": {"id": "usr_ceo", "role": "ceo"},
        "session_id": "sess-ag-1",
        "query": "Những chỉ số nào đang có cảnh báo nghiêm trọng?",
        "data_profile": "real",
    })
    ans_m1 = out_alert_ceo["answer"]
    assert ans_m1["response_mode"] == "alert_triage"
    assert ans_m1["trend"] is None
    m1_keys = [r["kpi_key"] for r in ans_m1["table"]]
    assert "ty_le_su_dung_han_muc" in m1_keys
    assert "dong_tien_ra" not in m1_keys

    out_alert_kho = graph.invoke({
        "request_id": "ag-m1-kho",
        "user": {"id": "usr_kho", "role": "quan_ly_kho"},
        "session_id": "sess-ag-1b",
        "query": "Những chỉ số nào đang có cảnh báo nghiêm trọng?",
        "data_profile": "real",
    })
    assert "ty_le_su_dung_han_muc" not in [r["kpi_key"] for r in out_alert_kho["answer"]["table"]]

    # 2. scalar_fact
    out_scalar = graph.invoke({
        "request_id": "ag-m2",
        "user": {"id": "usr_ceo", "role": "ceo"},
        "session_id": "sess-ag-2",
        "query": "Tổng dư nợ ngắn hạn tại các ngân hàng hiện tại là bao nhiêu?",
        "data_profile": "real",
    })
    ans_m2 = out_scalar["answer"]
    assert ans_m2["response_mode"] == "scalar_fact"
    assert len(ans_m2["figures"]) >= 1

    # 3. ranking_table
    out_rank = graph.invoke({
        "request_id": "ag-m3",
        "user": {"id": "usr_kho", "role": "quan_ly_kho"},
        "session_id": "sess-ag-3",
        "query": "Top 10 mã hàng tồn theo giá trị",
        "data_profile": "real",
    })
    ans_m3 = out_rank["answer"]
    assert ans_m3["response_mode"] == "ranking_table"
    assert len(ans_m3["table"]) == 10
    assert ans_m3["trend"] is None
    assert ans_m3["explanation"] is None

    # 4. kpi_deep_dive
    out_deep = graph.invoke({
        "request_id": "ag-m4",
        "user": {"id": "usr_ceo", "role": "ceo"},
        "session_id": "sess-ag-4",
        "query": "Phân tích xu hướng tỷ lệ sử dụng hạn mức tín dụng hiện nay và đề xuất xử lý?",
        "data_profile": "real",
    })
    ans_m4 = out_deep["answer"]
    assert ans_m4["response_mode"] == "kpi_deep_dive"
    assert ans_m4["trend"] is not None
    assert len(ans_m4["trend"]["related_kpis"]) >= 1
    assert len(ans_m4["advice"]) >= 1

    # 5. abstention
    out_abs = graph.invoke({
        "request_id": "ag-m5",
        "user": {"id": "usr_ceo", "role": "ceo"},
        "session_id": "sess-ag-5",
        "query": "Top 10 nhân viên kinh doanh có doanh số cao nhất",
        "data_profile": "real",
    })
    ans_m5 = out_abs["answer"]
    assert ans_m5["response_mode"] == "abstention"
    assert len(ans_m5["suggested_questions"]) >= 1
