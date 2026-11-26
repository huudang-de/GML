# Gỗ Minh Long v2 Multi-KPI Topic Correlation, TrendAnalyst & DecisionAdvisor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable automatic multi-KPI topic correlation in `TrendAnalystAgent` and cross-metric prescriptive recommendations in `DecisionAdvisorAgent` so querying a single KPI automatically compares related KPIs in the same business topic and surfaces holistic decisions.

**Architecture:** Add `RelatedKpiMetric` and `Trend.related_kpis` (`v2/app/agents/models.py`), implement RBAC-filtered topic cluster correlation (`TOPIC_RELATED_KPIS` + `load_related_topic_kpis`) inside `TrendAnalystAgent` (`v2/app/agents/trend_agent.py`), upgrade `DecisionAdvisorAgent` (`v2/app/agents/advisor.py`) to ingest `Decimal` SQL rows + `trend.related_kpis` + `SOP-01..04` allowlist resolution, and register `trend.related_kpis` values in `SynthesizerAgent` (`v2/app/agents/synthesizer.py`) + `ChatPage` UI helpers.

**Tech Stack:** Python 3.13, FastAPI, Pydantic v2, SQLAlchemy, LangGraph, React + TypeScript + Vitest, Pytest.

**Spec:** `docs/plans/06-v2-multi-kpi-trend-and-advisor/2026-11-26-v2-multi-kpi-trend-and-advisor-design.md`

## Global Constraints

- Preserve 100% pass rate across all existing 324 Python tests and 36 frontend `vitest` tests.
- Every related KPI lookup in `load_related_topic_kpis` MUST check `can_access_kpi(role, related_key)` before executing SQL so RBAC is never bypassed (e.g., `quan_ly_kho` can only correlate inventory KPIs on `ai_v_ton_kho`; `ke_toan_truong` never queries `ai_v_ton_kho`).
- Zero LLM calculation in `TrendAnalystAgent`: related KPI values and threshold levels are computed strictly via validated read-only SQL on `ai_views.*` and deterministic threshold rules.
- All `Advice` items emitted by `DecisionAdvisorAgent` (including triggered related-KPI rules and `SOP-01..04` playbooks) must pass `TC-T3-11` allowlist validation, carry `MANDATORY_DISCLAIMER` (`TC-T3-12`), and be accepted by `resolve_approved_action` when creating actions via `POST /v1/actions`.

## Review Focus

1. **RBAC isolation in `load_related_topic_kpis`:** When `ke_toan_truong` queries `ty_le_ton_kho_tren_doanh_thu` or `quan_ly_kho` queries `gia_tri_hang_ton_kho`, any related KPI requiring a view outside `get_allowed_views(role)` (such as `ai_v_bctc` for `quan_ly_kho`) must be skipped silently without raising `SqlRejected` or leaking unauthorized figures.
2. **PostgreSQL `Decimal` handling in `run_advisor`:** `sql_state["rows"]` containing `Decimal("0.9182")` or `Decimal("12000000000")` (without `trend_state`) must be parsed as `float` into `kpi_values` and trigger threshold advice and `SOP-01..04` playbooks.
3. **`SOP-01..04` action creation contract (`resolve_approved_action`):** Calling `resolve_approved_action("SOP-01: Cash Crunch SOP", "nghiem_trong", action_text)` or `resolve_approved_action("dong_tien_rong", "nghiem_trong", sop_action_text)` must resolve `(canonical_action, authority_role)` from `cfo_playbooks.yaml` instead of returning `None`.
4. **Cross-KPI advice activation via `trend.related_kpis`:** Querying a KPI without static thresholds of its own (e.g. `du_no_ngan_han`) whose related topic KPI (`ty_le_su_dung_han_muc`) breaches `>= 0.90` in `trend_state["related_kpis"]` must surface the `ty_le_su_dung_han_muc` advice in `run_advisor`.
5. **M-08 numerical grounding for `related_kpis`:** `run_synthesizer` must add `[m.value for m in trend_obj.related_kpis]` to `allowed_values` so narratives referencing related KPI numbers never trigger a false `UNGROUNDED_NUMBER` warning.

---

### Task 1: `RelatedKpiMetric` Model & RBAC-Safe Multi-KPI Topic Correlation in `TrendAnalystAgent`

**Files:**
- Modify: `v2/app/agents/models.py`
- Modify: `v2/app/agents/trend_agent.py`
- Modify: `v2/app/agents/synthesizer.py`
- Test: `v2/tests/unit/test_trend_and_advisor_t3.py`

**Interfaces:**
- Consumes: `can_access_kpi`, `get_allowed_views` (`v2/app/core/security.py`), `load_kpis`, `load_golden_queries` (`v2/app/knowledge/loader.py`), `validate` (`v2/app/sql/validator.py`), `execute_validated_sql` (`v2/app/sql/executor.py`)
- Produces:
  - `RelatedKpiMetric(kpi_key: str, ten: str, value: float, unit: str, level: Literal["binh_thuong", "canh_bao", "nghiem_trong"] = "binh_thuong")` in `v2/app/agents/models.py`.
  - `Trend.related_kpis: list[RelatedKpiMetric] = Field(default_factory=list)` in `v2/app/agents/models.py`.
  - `TOPIC_RELATED_KPIS: dict[str, list[str]]` and `load_related_topic_kpis(primary_kpi: str, role: str = "ceo", data_profile: str = "real", engine: Engine | None = None, max_related: int = 3) -> list[RelatedKpiMetric]` in `v2/app/agents/trend_agent.py`.
  - `analyze_kpi_trend` attaches `related_kpis` to `Trend` and appends `" Tương quan chỉ số cùng chủ đề: ..."` to `Trend.summary_text` when `related_kpis` is non-empty.
  - `run_synthesizer` (`v2/app/agents/synthesizer.py`) appends `[rk.value for rk in trend_obj.related_kpis]` to `allowed_values`.

- [ ] **Step 1: Write failing unit tests in `v2/tests/unit/test_trend_and_advisor_t3.py`**

```python
def test_load_related_topic_kpis_combines_same_topic_and_enforces_rbac():
    from app.agents.trend_agent import analyze_kpi_trend, load_related_topic_kpis

    # 1. CEO querying du_no_ngan_han gets related D1 credit/debt KPIs (including ty_le_su_dung_han_muc)
    related_d1 = load_related_topic_kpis("du_no_ngan_han", role="ceo", data_profile="real")
    rel_keys_d1 = [r.kpi_key for r in related_d1]
    assert "ty_le_su_dung_han_muc" in rel_keys_d1
    assert len(related_d1) <= 3

    # 2. quan_ly_kho querying gia_tri_hang_ton_kho ONLY gets related KPIs on ai_v_ton_kho (never ai_v_bctc)
    related_kho = load_related_topic_kpis("gia_tri_hang_ton_kho", role="quan_ly_kho", data_profile="real")
    rel_keys_kho = [r.kpi_key for r in related_kho]
    assert "so_luong_hang_ton_kho" in rel_keys_kho
    assert "ty_le_ton_kho_tren_doanh_thu" not in rel_keys_kho  # requires ai_v_bctc

    # 3. analyze_kpi_trend populates trend.related_kpis and mentions correlation in summary_text
    trend_obj, _, err = analyze_kpi_trend("ty_le_su_dung_han_muc", role="ceo", data_profile="real")
    assert err is None and trend_obj is not None
    assert len(trend_obj.related_kpis) >= 1
    assert "Tương quan chỉ số cùng chủ đề:" in trend_obj.summary_text
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest -q v2/tests/unit/test_trend_and_advisor_t3.py -k test_load_related_topic_kpis_combines_same_topic_and_enforces_rbac`
Expected: FAIL with `ImportError: cannot import name 'load_related_topic_kpis'`

- [ ] **Step 3: Implement `RelatedKpiMetric`, `TOPIC_RELATED_KPIS`, `load_related_topic_kpis`, and `analyze_kpi_trend` / `run_synthesizer` updates**

- [ ] **Step 4: Run tests to verify pass**

Run: `pytest -q v2/tests/unit/test_trend_and_advisor_t3.py v2/tests/unit/test_synthesizer_and_graph_t3.py`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add v2/app/agents/models.py v2/app/agents/trend_agent.py v2/app/agents/synthesizer.py v2/tests/unit/test_trend_and_advisor_t3.py
git commit -m "feat(v2-trend): add RBAC-safe multi-KPI topic correlation to TrendAnalystAgent"
```

---

### Task 2: Upgrade `DecisionAdvisorAgent` (`Decimal` Support, Cross-KPI Advice from `related_kpis`, `SOP-01..04` Action Resolution & Config Cleanup)

**Files:**
- Modify: `v2/app/agents/advisor.py`
- Modify: `v2/app/core/config.py`
- Modify: `v2/tests/unit/test_services_p4r.py`
- Test: `v2/tests/unit/test_trend_and_advisor_t3.py`

**Interfaces:**
- Consumes: `Trend.related_kpis` (`v2/app/agents/models.py`), `load_cfo_playbooks` (`v2/app/knowledge/loader.py`)
- Produces:
  - `run_advisor(kpi_keys, sql_state, trend_state, llm_client)` in `v2/app/agents/advisor.py`:
    - Supports `Decimal` in `sql_state["rows"]` and maps SQL metric column aliases (`total_value`, `tong_tien_gui`, `du_no_goc`, `gia_tri_phai_thu`, `gia_tri_phai_tra`) to `kpi_values`.
    - Ingests `trend_state.get("related_kpis", [])` into `kpi_values` and evaluates threshold rules across `[...kpi_keys, ...related_kpi_keys]` (deduplicated) so related-KPI breaches in the same topic automatically surface actionable advice.
  - `resolve_approved_action(kpi_key: str, level: str, text: str) -> tuple[str, str] | None` in `v2/app/agents/advisor.py`:
    - Resolves approved actions from both `business_rules.yaml` AND `cfo_playbooks.yaml` (`SOP-01..04`, matching either `f"{pb_id}: {pb_name}"`, `pb_id`, or `pb["kpi_key"]`).
  - `Settings.llm_fallback_models: list[str] = []` default in `v2/app/core/config.py` (removing the deprecated 404 models from default config while keeping fallback loop support when configured).

- [ ] **Step 1: Write failing unit tests in `v2/tests/unit/test_trend_and_advisor_t3.py`**

```python
def test_advisor_handles_decimal_sql_rows_related_kpis_and_sop_resolution():
    from decimal import Decimal
    from app.agents.advisor import resolve_approved_action, run_advisor

    # 1. Decimal value in sql_state without trend_state triggers threshold advice
    advices_dec, _ = run_advisor(
        kpi_keys=["ty_le_su_dung_han_muc"],
        sql_state={"rows": [{"ty_le_su_dung_han_muc": Decimal("0.92")}]},
    )
    assert any(a.kpi_key == "ty_le_su_dung_han_muc" and a.level == "nghiem_trong" for a in advices_dec)

    # 2. Querying du_no_ngan_han with breaching related_kpis surfaces ty_le_su_dung_han_muc advice
    advices_rel, _ = run_advisor(
        kpi_keys=["du_no_ngan_han"],
        sql_state={"rows": [{"du_no_ngan_han": Decimal("236000000000")}]},
        trend_state={
            "kpi_key": "du_no_ngan_han",
            "series": [{"period": "2026-07", "value": 236000000000.0}],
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
    )
    assert any(a.kpi_key == "ty_le_su_dung_han_muc" and a.level == "nghiem_trong" for a in advices_rel)

    # 3. resolve_approved_action resolves SOP-01..04 playbook actions
    sop_act = "Kích hoạt chính sách chiết khấu thanh toán sớm 1.0 - 1.5% đối với các đại lý nợ lớn trong hạn để khuyến khích nộp tiền mặt ngay."
    resolved = resolve_approved_action("SOP-01: Cash Crunch SOP", "nghiem_trong", sop_act)
    assert resolved is not None
    assert resolved[1] == "ceo"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest -q v2/tests/unit/test_trend_and_advisor_t3.py -k test_advisor_handles_decimal_sql_rows_related_kpis_and_sop_resolution`
Expected: FAIL

- [ ] **Step 3: Implement `advisor.py` and `config.py` updates (and update `test_services_p4r.py` if needed for default `llm_fallback_models`)**

- [ ] **Step 4: Run tests to verify pass**

Run: `pytest -q v2/tests/unit/test_trend_and_advisor_t3.py v2/tests/unit/test_services_p4r.py v2/tests/unit/test_sql_pipeline_t3.py`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add v2/app/agents/advisor.py v2/app/core/config.py v2/tests/unit/test_trend_and_advisor_t3.py v2/tests/unit/test_services_p4r.py
git commit -m "feat(v2-advisor): support Decimal SQL values, cross-KPI advice from related_kpis, and SOP action resolution"
```

---

### Task 3: Render Multi-KPI Topic Comparison Chips on `ChatPage` (`v2/web/`) & End-to-End Integration Verification

**Files:**
- Modify: `v2/web/src/lib/types.ts`
- Modify: `v2/web/src/pages/chatAndAdminHelpers.ts`
- Modify: `v2/web/src/pages/ChatPage.tsx`
- Modify: `v2/web/src/pages/__tests__/chat_and_admin.test.ts`
- Modify: `v2/tests/integration/test_adhoc_breakdown_and_abstention.py`

**Interfaces:**
- Consumes: `answer.trend.related_kpis` from `POST /v1/chat`
- Produces:
  - `ChatRelatedKpiItem` parsed in `parseChatAnswer` (`v2/web/src/pages/chatAndAdminHelpers.ts`: `relatedKpis: ChatRelatedKpiItem[]`) and rendered as a clean **"Tương quan KPI cùng chủ đề"** comparison strip inside assistant turn cards in `v2/web/src/pages/ChatPage.tsx`.
  - Integration test in `v2/tests/integration/test_adhoc_breakdown_and_abstention.py` verifying that asking about a single KPI (`"Dư nợ ngắn hạn hiện tại là bao nhiêu?"` as `ceo`) returns `answer.trend.related_kpis` with same-topic KPIs (`ty_le_su_dung_han_muc`, `han_muc_con_lai`, etc.) AND triggers cross-KPI `answer.advice` for `ty_le_su_dung_han_muc`.

- [ ] **Step 1: Write failing frontend & integration tests**
  - In `v2/web/src/pages/__tests__/chat_and_admin.test.ts`: assert `parseChatAnswer` extracts `trend.related_kpis` into `parsed.relatedKpis` with `kpiKey`, `name`, `value`, `unit`, `level`.
  - In `v2/tests/integration/test_adhoc_breakdown_and_abstention.py`: add `test_single_kpi_query_combines_related_topic_kpis_and_cross_advice` testing `build_analytical_graph().invoke({"query": "Dư nợ ngắn hạn hiện tại là bao nhiêu?", "user": {"id": "usr_ceo", "role": "ceo"}, "data_profile": "real"})`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix v2/web run test -- --run` and `pytest -q v2/tests/integration/test_adhoc_breakdown_and_abstention.py -k test_single_kpi_query_combines_related_topic_kpis_and_cross_advice`
Expected: FAIL

- [ ] **Step 3: Implement `relatedKpis` parsing & UI strip in `v2/web/` and run integration test**

- [ ] **Step 4: Run frontend test/build & backend pytest verification**

Run: `npm.cmd --prefix v2/web run test -- --run && npm.cmd --prefix v2/web run build` and `pytest -q v2/tests/integration/test_adhoc_breakdown_and_abstention.py`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add v2/web/src/lib/types.ts v2/web/src/pages/chatAndAdminHelpers.ts v2/web/src/pages/ChatPage.tsx v2/web/src/pages/__tests__/chat_and_admin.test.ts v2/tests/integration/test_adhoc_breakdown_and_abstention.py
git commit -m "feat(v2-chat): surface multi-KPI topic correlation strip in Chat UI and add e2e integration test"
```
