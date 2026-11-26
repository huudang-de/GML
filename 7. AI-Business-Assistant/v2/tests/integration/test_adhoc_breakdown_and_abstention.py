"""Integration tests for ad-hoc Top-N breakdowns, RBAC enforcement, and abstention gate.

Verifies end-to-end execution against real PostgreSQL ai_views using
HeuristicGoldenSqlClient and build_analytical_graph() (offline mode via conftest.py).
"""

import pytest

from app.agents.sql_agent import run_sql_pipeline
from app.agents.synthesizer import run_synthesizer
from app.orchestration.graph import build_analytical_graph
from app.orchestration.state import ChatState
from app.sql.generator import HeuristicGoldenSqlClient


@pytest.mark.parametrize("role", ["quan_ly_kho", "ceo"])
def test_top_10_inventory_by_value_pipeline_and_synthesizer(role: str):
    """Top 10 mã hàng tồn theo giá trị returns 10 descending rows and populated Answer.table."""
    question = "Top 10 mã hàng tồn theo giá trị"
    sql_out = run_sql_pipeline(
        question=question,
        role=role,
        data_profile="real",
        llm_client=HeuristicGoldenSqlClient(),
    )

    assert sql_out.status == "ok"
    assert sql_out.row_count == 10
    assert len(sql_out.rows) == 10
    assert sql_out.confidence >= 0.45

    state: ChatState = {
        "request_id": f"int-inv-{role}",
        "user": {"id": f"u-{role}", "role": role},
        "session_id": "sess-int-01",
        "query": question,
        "data_profile": "real",
        "kpi_keys": sql_out.kpi_keys,
        "sql": {
            "sql": sql_out.sql,
            "columns": sql_out.columns,
            "rows": sql_out.rows,
            "row_count": sql_out.row_count,
            "status": sql_out.status,
            "confidence": sql_out.confidence,
            "source_query_id": sql_out.source_query_id,
        },
        "warnings": sql_out.warnings,
        "errors": [],
        "trace": [],
    }
    answer, _ = run_synthesizer(state)

    assert len(answer.table) == 10
    values = [float(row["total_value"]) for row in answer.table]
    assert values == sorted(values, reverse=True)
    assert len(answer.figures) >= 1
    assert answer.confidence >= 0.45

    top_label = answer.table[0].get("product_name") or answer.table[0].get("product_code")
    assert top_label and str(top_label) in answer.summary


def test_top_5_ar_customers_ke_toan_truong():
    """Top 5 khách hàng nợ phải thu lớn nhất as ke_toan_truong returns <= 5 descending rows."""
    question = "Top 5 khách hàng nợ phải thu lớn nhất"
    sql_out = run_sql_pipeline(
        question=question,
        role="ke_toan_truong",
        data_profile="real",
        llm_client=HeuristicGoldenSqlClient(),
    )

    assert sql_out.status == "ok"
    assert 1 <= sql_out.row_count <= 5
    assert 1 <= len(sql_out.rows) <= 5

    state: ChatState = {
        "request_id": "int-ar-ktt",
        "user": {"id": "u-ktt", "role": "ke_toan_truong"},
        "session_id": "sess-int-02",
        "query": question,
        "data_profile": "real",
        "kpi_keys": sql_out.kpi_keys,
        "sql": {
            "sql": sql_out.sql,
            "columns": sql_out.columns,
            "rows": sql_out.rows,
            "row_count": sql_out.row_count,
            "status": sql_out.status,
            "confidence": sql_out.confidence,
            "source_query_id": sql_out.source_query_id,
        },
        "warnings": sql_out.warnings,
        "errors": [],
        "trace": [],
    }
    answer, _ = run_synthesizer(state)

    if len(sql_out.rows) > 1:
        assert 1 < len(answer.table) <= 5
        values = [float(row["gia_tri_phai_thu"]) for row in answer.table]
        assert values == sorted(values, reverse=True)
    else:
        assert len(answer.figures) >= 1


def test_inventory_by_warehouse_quan_ly_kho():
    """Tồn kho theo từng kho as quan_ly_kho groups by warehouse_code and warehouse_name."""
    question = "Tồn kho theo từng kho"
    sql_out = run_sql_pipeline(
        question=question,
        role="quan_ly_kho",
        data_profile="real",
        llm_client=HeuristicGoldenSqlClient(),
    )

    assert sql_out.status == "ok"
    assert sql_out.row_count >= 1
    assert len(sql_out.rows) >= 1
    for row in sql_out.rows:
        assert "warehouse_code" in row
        assert "warehouse_name" in row
        assert "total_value" in row

    warehouses = [row["warehouse_code"] for row in sql_out.rows]
    assert len(warehouses) == len(set(warehouses))

    state: ChatState = {
        "request_id": "int-wh-qlk",
        "user": {"id": "u-qlk", "role": "quan_ly_kho"},
        "session_id": "sess-int-03",
        "query": question,
        "data_profile": "real",
        "kpi_keys": sql_out.kpi_keys,
        "sql": {
            "sql": sql_out.sql,
            "columns": sql_out.columns,
            "rows": sql_out.rows,
            "row_count": sql_out.row_count,
            "status": sql_out.status,
            "confidence": sql_out.confidence,
            "source_query_id": sql_out.source_query_id,
        },
        "warnings": sql_out.warnings,
        "errors": [],
        "trace": [],
    }
    answer, _ = run_synthesizer(state)

    if len(sql_out.rows) > 1:
        assert len(answer.table) == len(sql_out.rows)
        values = [float(row["total_value"]) for row in answer.table]
        assert values == sorted(values, reverse=True)


def test_unsupported_sales_rep_breakdown_abstains_cleanly():
    """Unsupported breakdown abstains cleanly with no_data and no misleading scalar total."""
    question = "Top 10 nhân viên kinh doanh có doanh số cao nhất"
    sql_out = run_sql_pipeline(
        question=question,
        role="ceo",
        data_profile="real",
        llm_client=HeuristicGoldenSqlClient(),
    )

    assert sql_out.status == "no_data"
    assert sql_out.sql is None
    assert sql_out.rows == []
    assert sql_out.error

    graph = build_analytical_graph()
    out = graph.invoke(
        {
            "request_id": "int-abstain-ceo",
            "user": {"id": "u-ceo", "role": "ceo"},
            "session_id": "sess-int-04",
            "query": question,
            "data_profile": "real",
            "warnings": [],
            "errors": [],
            "trace": [],
        }
    )
    ans = out.get("answer", {})
    assert out.get("needs_clarification") is True
    assert ans.get("figures") == []
    assert ans.get("table") == []
    assert ans.get("confidence", 0.0) == 0.0


def test_top_10_inventory_rbac_blocked_for_ke_toan_truong():
    """ke_toan_truong cannot access ai_v_ton_kho via Semantic Breakdown Compiler."""
    question = "Top 10 mã hàng tồn theo giá trị"
    sql_out = run_sql_pipeline(
        question=question,
        role="ke_toan_truong",
        data_profile="real",
        llm_client=HeuristicGoldenSqlClient(),
    )

    assert sql_out.status in ("rejected", "no_data")
    assert sql_out.error == "RBAC_DENIED"
    assert sql_out.sql is None
    assert sql_out.rows == []

    graph = build_analytical_graph()
    out = graph.invoke(
        {
            "request_id": "int-rbac-ktt",
            "user": {"id": "u-ktt", "role": "ke_toan_truong"},
            "session_id": "sess-int-05",
            "query": question,
            "data_profile": "real",
            "warnings": [],
            "errors": [],
            "trace": [],
        }
    )
    ans = out.get("answer", {})
    assert out.get("needs_clarification") is True
    assert ans.get("figures") == []
    assert ans.get("table") == []
    assert ans.get("confidence", 0.0) == 0.0


def test_single_kpi_query_combines_related_topic_kpis_and_cross_advice():
    """Single-KPI query correlates same-topic KPIs and triggers cross-KPI advisor rules."""
    graph = build_analytical_graph()
    out = graph.invoke(
        {
            "request_id": "int-multi-kpi-ceo",
            "user": {"id": "usr_ceo", "role": "ceo"},
            "session_id": "sess-int-06",
            "query": "Dư nợ ngắn hạn hiện tại là bao nhiêu?",
            "data_profile": "real",
            "warnings": [],
            "errors": [],
            "trace": [],
        }
    )

    answer = out.get("answer", {})
    trend = answer.get("trend") or {}
    related_kpis = trend.get("related_kpis") or []
    related_keys = [rk.get("kpi_key") for rk in related_kpis if isinstance(rk, dict)]
    assert "ty_le_su_dung_han_muc" in related_keys

    advice_list = answer.get("advice") or []
    assert any(
        isinstance(adv, dict)
        and adv.get("kpi_key") == "ty_le_su_dung_han_muc"
        and adv.get("level") == "nghiem_trong"
        for adv in advice_list
    )


def test_post_actions_accepts_cross_kpi_related_advice_and_sop_playbook():
    """POST /v1/actions accepts both cross-KPI related_kpis advice and SOP-01..04 playbook actions."""
    import json
    import uuid
    from fastapi.testclient import TestClient
    import sqlalchemy as sa

    from app.api.main import create_app
    from app.core.config import get_settings
    from app.services import iam_service
    from db.apply_db import get_admin_engine, get_app_engine, get_iam_engine

    cfg = get_settings()
    app = create_app(settings=cfg)
    app_engine = get_app_engine(app_uri=cfg.get_app_uri("real"))
    iam_engine = get_iam_engine(app_uri=cfg.get_app_uri("real"))
    temp_uname = f"ceo_cross_{uuid.uuid4().hex[:8]}"
    ceo_user, _ = iam_service.create_user(
        iam_engine,
        username=temp_uname,
        display_name="CEO Cross KPI Test",
        role="ceo",
        allowed_profiles=["real", "synth"],
        must_change_password=False,
    )
    ceo_uid = ceo_user["user_id"]
    raw_token, _ = iam_service.create_session(iam_engine, ceo_uid)
    headers = {"Authorization": f"Bearer {raw_token}"}

    req_id = f"req-cross-act-{uuid.uuid4().hex[:8]}"
    answer_payload = {
        "summary": "Dư nợ ngắn hạn 236 tỷ",
        "trend": {
            "kpi_key": "du_no_ngan_han",
            "related_kpis": [
                {
                    "kpi_key": "ty_le_su_dung_han_muc",
                    "ten": "Tỷ lệ sử dụng hạn mức",
                    "value": 0.9182,
                    "unit": "%",
                    "level": "nghiem_trong",
                }
            ],
        },
        "advice": [
            {
                "kpi_key": "ty_le_su_dung_han_muc",
                "level": "nghiem_trong",
                "actions": [
                    "Kích hoạt phương án khẩn cấp: ngừng toàn bộ các khoản giải ngân mới chưa cấp thiết."
                ],
                "authority_role": "ceo",
                "disclaimer": "Gợi ý tham khảo từ quy tắc nghiệp vụ, cần người có thẩm quyền quyết định",
            },
            {
                "kpi_key": "SOP-01: Cash Crunch SOP",
                "level": "nghiem_trong",
                "actions": [
                    "Kích hoạt chính sách chiết khấu thanh toán sớm 1.0 - 1.5% đối với các đại lý nợ lớn trong hạn để khuyến khích nộp tiền mặt ngay."
                ],
                "authority_role": "ceo",
                "disclaimer": "Gợi ý tham khảo từ quy tắc nghiệp vụ, cần người có thẩm quyền quyết định",
            },
        ],
    }

    with app_engine.begin() as conn:
        conn.execute(
            sa.text(
                """
                INSERT INTO app.chat_turn (
                    session_id, user_id, query, standalone_query, intent, kpi_keys,
                    sql_query, answer, confidence, request_id
                ) VALUES (
                    'sess-cross-act', :uid, 'Dư nợ ngắn hạn?', 'Dư nợ ngắn hạn?',
                    'sql_only', ARRAY['du_no_ngan_han'], 'SELECT 1;',
                    CAST(:answer_json AS jsonb), 0.95, :req_id
                )
                """
            ),
            {"uid": ceo_uid, "answer_json": json.dumps(answer_payload), "req_id": req_id},
        )

    try:
        with TestClient(app) as client:
            r1 = client.post(
                "/v1/actions?profile=real",
                headers=headers,
                json={
                    "source_type": "chat",
                    "source_ref": req_id,
                    "kpi_key": "ty_le_su_dung_han_muc",
                    "level": "nghiem_trong",
                    "title": "Kích hoạt phương án khẩn cấp: ngừng toàn bộ các khoản giải ngân mới chưa cấp thiết.",
                },
            )
            assert r1.status_code == 201, r1.text
            assert r1.json()["kpi_key"] == "ty_le_su_dung_han_muc"

            r2 = client.post(
                "/v1/actions?profile=real",
                headers=headers,
                json={
                    "source_type": "chat",
                    "source_ref": req_id,
                    "kpi_key": "SOP-01: Cash Crunch SOP",
                    "level": "nghiem_trong",
                    "title": "Kích hoạt chính sách chiết khấu thanh toán sớm 1.0 - 1.5% đối với các đại lý nợ lớn trong hạn để khuyến khích nộp tiền mặt ngay.",
                },
            )
            assert r2.status_code == 201, r2.text
            assert r2.json()["kpi_key"] == "dong_tien_rong"
    finally:
        with app_engine.begin() as conn:
            conn.execute(sa.text("DELETE FROM app.action_item WHERE source_ref = :rid"), {"rid": req_id})
            conn.execute(sa.text("DELETE FROM app.chat_turn WHERE request_id = :rid"), {"rid": req_id})
        iam_service.revoke_session(iam_engine, raw_token)
        admin_eng = get_admin_engine(profile="real")
        with admin_eng.begin() as conn:
            conn.execute(sa.text("DELETE FROM iam.user_session WHERE user_id = :uid"), {"uid": ceo_uid})
            conn.execute(sa.text("DELETE FROM iam.auth_event WHERE user_id = :uid"), {"uid": ceo_uid})
            conn.execute(sa.text("DELETE FROM iam.app_user WHERE user_id = :uid"), {"uid": ceo_uid})
