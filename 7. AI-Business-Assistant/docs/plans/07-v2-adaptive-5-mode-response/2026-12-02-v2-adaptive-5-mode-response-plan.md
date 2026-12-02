# Gỗ Minh Long v2 Adaptive 5-Mode Response & Live Alert Triage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade intent classification, LangGraph routing, live alert triage, response synthesis, and `ChatPage.tsx` so every chat query is routed and rendered in its exact matching mode among the 5 approved templates (`alert_triage`, `scalar_fact`, `ranking_table`, `kpi_deep_dive`, `abstention`).

**Architecture:** Introduce `ResponseMode` across `ChatState` and `Answer`; expand `intent.py` with regex-backed alert triage detection and `classify_response_mode`; update `routing.py` to short-circuit `explain`/`trend` on `alert_triage`, `ranking_table`, and multi-row SQL results; upgrade `create_alert_summary_node` in `graph.py` to perform RBAC-filtered live KPI threshold scanning merged with `app.alert_event`; add `MIN_GOLDEN_SIMILARITY = 0.38` in `generator.py` plus role-aware `suggested_questions` on `abstention`; and implement 5 mode-specific layouts (including Progressive Disclosure and CSV export) in `ChatPage.tsx`.

**Tech Stack:** Python 3.13, FastAPI, Pydantic v2, SQLAlchemy, LangGraph, React + TypeScript + Tailwind CSS + `shadcn/ui`, Vitest, Pytest.

**Spec:** `docs/plans/07-v2-adaptive-5-mode-response/2026-12-02-v2-adaptive-5-mode-response-design.md`

## Global Constraints

- Preserve 100% pass rate across all existing 329 Python tests (`pytest -q`) and 37 frontend `vitest` tests.
- Calling `route_after_join({"kpi_keys": ["du_no"]})` with no `response_mode` key in state MUST continue returning `["explain", "trend"]` so existing unit tests in `test_orchestration_routing.py` pass unchanged.
- In `scalar_fact` mode, backend `Answer` still populates `trend` and `advice` when available (so `test_single_kpi_query_combines_related_topic_kpis_and_cross_advice` remains green and `ChatPage.tsx` can expand `[📈 Xem xu hướng & tương quan]` / `[🎯 Xem khuyến nghị xử lý]` client-side with zero extra network calls), while setting `answer.response_mode = "scalar_fact"`.
- `create_alert_summary_node` MUST enforce `can_access_kpi(role, kpi_key)` on both `app.alert_event` rows and live threshold-scanned KPIs so `quan_ly_kho` never sees financial alerts and `ke_toan_truong` never sees `ai_v_ton_kho` alerts.
- `MIN_GOLDEN_SIMILARITY` in `HeuristicGoldenSqlClient` MUST be set to `0.38` (empirically verified below the minimum valid `role_profiles.yaml` score `0.3984` and `benchmark.yaml` score `0.4159`, and above the false-positive `0.3523` match).

## Review Focus

1. **Alert Triage vs. Single-KPI Threshold Question:** `"Những chỉ số nào đang có cảnh báo nghiêm trọng?"` and `"KPI nào đang vượt ngưỡng?"` must classify as `intent = "alert"` (`response_mode = "alert_triage"`), whereas `"Tỷ lệ sử dụng hạn mức tín dụng hiện nay đang ở mức an toàn hay cảnh báo?"` (from `role_profiles.yaml`) names a specific KPI and must remain `intent = "sql_only"` (`response_mode = "kpi_deep_dive"`), and `"Ngưỡng cảnh báo là bao nhiêu?"` must remain `intent = "rag_only"`.
2. **Severity Filtering in `alert_triage`:** When the query asks specifically for `"nghiêm trọng"` / `"khẩn cấp"` / `"critical"`, `alert_summary_node` must filter out `"canh_bao"` / `"warning"` alerts so only critical breaches are listed; when the query asks generally (`"Có cảnh báo nào đang mở?"`), both `"nghiem_trong"` and `"canh_bao"` are returned.
3. **RBAC Bug Fix in `alert_summary_node`:** `kpi_def.nguon_view` is a `list[str]`; replace the broken `if kpi_def.nguon_view not in allowed_views` check with `can_access_kpi(role, kpi_key)` and test that `quan_ly_kho` receives 0 financial alerts (`ty_le_su_dung_han_muc`).
4. **Multi-row `ranking_table` Short-Circuit:** When `sql_lookup` returns `len(rows) > 1` (e.g., `"Top 10 mã hàng tồn theo giá trị"`), `route_after_join` must route directly to `["confidence_gate"]` (skipping `explain`, `trend`, and `advise`) and `run_synthesizer` must set `answer.response_mode = "ranking_table"`.
5. **Clean Vietnamese `abstention` Copy & Suggestions:** `clarify_node` must strip internal prefixes like `"ABSTAIN_UNSUPPORTED_BREAKDOWN: ..."` into human-friendly Vietnamese guidance, set `answer.response_mode = "abstention"`, and attach role-appropriate `suggested_questions` from `load_role_profiles()`.

---

### Task 1: `ResponseMode` Contract, Expanded Alert Intent Classifier (`intent.py`), Adaptive `routing.py` & `MIN_GOLDEN_SIMILARITY` Gate

**Files:**
- Modify: `v2/app/orchestration/state.py`
- Modify: `v2/app/agents/models.py`
- Modify: `v2/app/agents/intent.py`
- Modify: `v2/app/orchestration/routing.py`
- Modify: `v2/app/orchestration/graph.py:195-214`
- Modify: `v2/app/sql/generator.py`
- Test: `v2/tests/unit/test_orchestration_routing.py`

**Interfaces:**
- Produces:
  - `ResponseMode = Literal["alert_triage", "scalar_fact", "ranking_table", "kpi_deep_dive", "abstention"]` in `v2/app/orchestration/state.py` and `ChatState.response_mode: ResponseMode`.
  - `Answer.response_mode: ResponseMode = "kpi_deep_dive"` and `Answer.suggested_questions: list[str] = Field(default_factory=list)` in `v2/app/agents/models.py`.
  - `classify_response_mode(query: str, intent: Intent) -> ResponseMode` in `v2/app/agents/intent.py` + expanded alert triage patterns in `classify_intent_heuristic`.
  - `classify_intent_node` in `v2/app/orchestration/graph.py` writes both `"intent"` and `"response_mode"` to state.
  - `route_after_join(state: ChatState) -> list[str]` in `v2/app/orchestration/routing.py` short-circuits to `["confidence_gate"]` when `intent == "alert"`, `response_mode in ("alert_triage", "ranking_table", "abstention")`, or `len((state.get("sql") or {}).get("rows") or []) > 1`.
  - `MIN_GOLDEN_SIMILARITY = 0.38` in `HeuristicGoldenSqlClient.generate_candidates` (`v2/app/sql/generator.py`).

- [ ] **Step 1: Write failing unit tests in `v2/tests/unit/test_orchestration_routing.py`**

```python
def test_alert_triage_and_five_response_modes_classification_and_routing():
    from app.agents.intent import classify_intent_heuristic, classify_response_mode
    from app.orchestration.routing import route_after_join

    # 1. Recommended prompt routes to 'alert' + 'alert_triage' (NOT sql_only / dong_tien_ra)
    q_alert = "Những chỉ số nào đang có cảnh báo nghiêm trọng?"
    intent_alert = classify_intent_heuristic(q_alert, role="ceo")
    assert intent_alert == "alert"
    assert classify_response_mode(q_alert, intent_alert) == "alert_triage"

    # 2. Specific single-KPI safety question stays sql_only + kpi_deep_dive
    q_kpi = "Tỷ lệ sử dụng hạn mức tín dụng hiện nay đang ở mức an toàn hay cảnh báo?"
    intent_kpi = classify_intent_heuristic(q_kpi, role="ceo")
    assert intent_kpi == "sql_only"
    assert classify_response_mode(q_kpi, intent_kpi) == "kpi_deep_dive"

    # 3. Direct scalar question -> scalar_fact; Top-N -> ranking_table
    assert classify_response_mode("Tổng dư nợ ngắn hạn hiện tại là bao nhiêu?", "sql_only") == "scalar_fact"
    assert classify_response_mode("Top 10 mã hàng tồn theo giá trị", "sql_only") == "ranking_table"

    # 4. route_after_join short-circuits ranking_table and multi-row SQL, preserves default
    assert route_after_join({"kpi_keys": ["gia_tri_hang_ton_kho"], "response_mode": "ranking_table"}) == ["confidence_gate"]
    assert route_after_join({"kpi_keys": ["gia_tri_hang_ton_kho"], "sql": {"rows": [{"a": 1}, {"a": 2}]}}) == ["confidence_gate"]
    assert route_after_join({"kpi_keys": ["du_no_ngan_han"], "response_mode": "scalar_fact"}) == ["explain", "trend"]
    assert route_after_join({"kpi_keys": ["du_no"]}) == ["explain", "trend"]
```

- [ ] **Step 2: Run test to verify failure**

Run: `pytest -q v2/tests/unit/test_orchestration_routing.py -k test_alert_triage_and_five_response_modes_classification_and_routing`
Expected: FAIL with `ImportError: cannot import name 'classify_response_mode'`

- [ ] **Step 3: Implement `ResponseMode`, `intent.py`, `routing.py`, `graph.py` (`classify_intent_node`), and `MIN_GOLDEN_SIMILARITY = 0.38` in `generator.py`**

- [ ] **Step 4: Run tests to verify pass**

Run: `pytest -q v2/tests/unit/test_orchestration_routing.py v2/tests/unit/test_sql_pipeline_t3.py v2/tests/unit/test_memory_and_orchestrator_t4.py`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add v2/app/orchestration/state.py v2/app/agents/models.py v2/app/agents/intent.py v2/app/orchestration/routing.py v2/app/orchestration/graph.py v2/app/sql/generator.py v2/tests/unit/test_orchestration_routing.py
git commit -m "feat(v2-intent): add 5 ResponseModes, expanded alert triage detection, adaptive routing, and similarity gate"
```

---

### Task 2: Live RBAC Alert Triage Engine (`alert_summary_node`) & 5-Mode Synthesis (`synthesizer.py`)

**Files:**
- Modify: `v2/app/orchestration/graph.py`
- Modify: `v2/app/agents/synthesizer.py`
- Test: `v2/tests/unit/test_synthesizer_and_graph_t3.py`

**Interfaces:**
- Consumes: `ResponseMode` (`state.py`), `Answer.response_mode` & `Answer.suggested_questions` (`models.py`), `can_access_kpi` (`security.py`), `evaluate_kpi_threshold_level`, `get_business_actions` (`advisor.py` / `loader.py`), `load_role_profiles` (`loader.py`)
- Produces:
  - Upgraded `create_alert_summary_node(app_engine, ro_engine, settings)` in `v2/app/orchestration/graph.py` (also wired into `build_analytical_graph` so both `build_analytical_graph` and `build_v2_graph` execute real alert triage!):
    - Enforces `can_access_kpi(role, kpi_key)` on `app.alert_event` rows (fixing the broken `kpi_def.nguon_view not in allowed_views` bug).
    - Scans all RBAC-accessible KPIs with non-empty `nguong` in `kpi_definitions.yaml` via their `golden_ref` SQL on `ro_engine`, evaluates `evaluate_kpi_threshold_level(kpi_key, val)`, merges & deduplicates by `kpi_key` (preferring `nghiem_trong` > `canh_bao`), filters to `nghiem_trong` when query specifies `"nghiêm trọng"` / `"nghiem trong"` / `"khẩn cấp"` / `"critical"`, and attaches `kpi_name`, `unit`, `threshold_expr`, `authority_role`, and `actions`.
  - Updated `run_synthesizer` and `create_clarify_node` in `v2/app/agents/synthesizer.py`:
    - `intent == "alert"`: sets `answer.response_mode = "alert_triage"`, populates `answer.table` (`kpi_key`, `ten_chi_so`, `gia_tri_hien_tai`, `nguong_vi_pham`, `muc_do`, `tham_quyen`), populates `answer.advice` for breaching KPIs with approved actions, and formats a clean Vietnamese triage summary.
    - `intent == "blocked"` or `clarify_node`: sets `answer.response_mode = "abstention"`, formats clean human-readable Vietnamese explanation (stripping `ABSTAIN_UNSUPPORTED_BREAKDOWN:` prefix), and populates `answer.suggested_questions` from `load_role_profiles()` for the caller's role.
    - `len(table_rows) > 1`: sets `answer.response_mode = "ranking_table"`.
    - Otherwise: sets `answer.response_mode = state.get("response_mode") or "kpi_deep_dive"`.

- [ ] **Step 1: Write failing unit/integration tests in `v2/tests/unit/test_synthesizer_and_graph_t3.py`**

```python
def test_live_alert_triage_and_abstention_modes_in_analytical_graph():
    from app.orchestration.graph import build_analytical_graph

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
```

- [ ] **Step 2: Run test to verify failure**

Run: `pytest -q v2/tests/unit/test_synthesizer_and_graph_t3.py -k test_live_alert_triage_and_abstention_modes_in_analytical_graph`
Expected: FAIL

- [ ] **Step 3: Implement `create_alert_summary_node` (`graph.py` + wire into `build_analytical_graph`) and 5-mode synthesis (`synthesizer.py`)**

- [ ] **Step 4: Run tests to verify pass**

Run: `pytest -q v2/tests/unit/test_synthesizer_and_graph_t3.py v2/tests/unit/test_orchestration_routing.py v2/tests/integration/test_adhoc_breakdown_and_abstention.py`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add v2/app/orchestration/graph.py v2/app/agents/synthesizer.py v2/tests/unit/test_synthesizer_and_graph_t3.py
git commit -m "feat(v2-triage): implement live RBAC alert triage scan and 5-mode response synthesizer"
```

---

### Task 3: 5-Mode Adaptive Rendering, Progressive Disclosure, CSV Export & Synced Quick-Ask Prompts in `ChatPage.tsx` (`v2/web/`)

**Files:**
- Modify: `v2/web/src/lib/types.ts`
- Modify: `v2/web/src/pages/chatAndAdminHelpers.ts`
- Modify: `v2/web/src/pages/ChatPage.tsx`
- Modify: `v2/web/src/pages/__tests__/chat_and_admin.test.ts`

**Interfaces:**
- Consumes: `answer.response_mode` and `answer.suggested_questions` from `POST /v1/chat`
- Produces:
  - `ResponseMode` type in `v2/web/src/lib/types.ts`.
  - `responseMode: ResponseMode` and `suggestedQuestions: string[]` on `ParsedChatAnswer` (`v2/web/src/pages/chatAndAdminHelpers.ts`), plus `inferResponseMode` fallback when legacy history turns lack `response_mode`, and synced `ROLE_FALLBACK_QUESTIONS` aligned with supported `ai_views` & `alert_triage`.
  - 5 distinct rendering layouts in `v2/web/src/pages/ChatPage.tsx`:
    1. `alert_triage`: Triage table with severity badges (`🔴 Nghiêm trọng` / `🟡 Cảnh báo`), per-row `🔍 Phân tích sâu` button (`sendQuery("Phân tích xu hướng và đề xuất xử lý chỉ số ...")`), priority `DecisionAdvisor` block, and `🎯 Tạo hành động`.
    2. `scalar_fact`: Compact primary figure card(s) + 1-line breach quick-note (if any `adviceGroups` or breaching `relatedKpis` exist) + **Progressive Disclosure** toggle pills (`📈 Xem xu hướng & tương quan`, `🎯 Xem khuyến nghị xử lý`) that expand/collapse the chart/related-KPIs and advice sections per message turn.
    3. `ranking_table`: Ranking summary + data table + **📥 Xuất CSV** button + SQL drawer (hiding single-KPI figure cards, time-series chart, and `relatedKpis` strip).
    4. `kpi_deep_dive`: Full executive report (Figures + Time-series `KpiChart` + `Tương quan KPI cùng chủ đề` + Anomalies + `DecisionAdvisor` + Explanation/RAG).
    5. `abstention`: Clean informational card explaining scope + clickable **"Bạn có thể hỏi thay thế"** suggestion chips (`parsed.suggestedQuestions`).

- [ ] **Step 1: Write failing unit tests in `v2/web/src/pages/__tests__/chat_and_admin.test.ts`**

```typescript
it("parses all 5 response modes, suggested_questions, and supported role fallback questions", () => {
  const triage = parseChatAnswer({
    response_mode: "alert_triage",
    summary: "Có 1 cảnh báo nghiêm trọng.",
    table: [{ kpi_key: "ty_le_su_dung_han_muc", muc_do: "nghiem_trong" }],
  });
  expect(triage.responseMode).toBe("alert_triage");

  const abstention = parseChatAnswer({
    response_mode: "abstention",
    summary: "Chưa hỗ trợ chiều nhân viên kinh doanh.",
    suggested_questions: ["Top 10 mã hàng tồn theo giá trị", "Dư nợ ngắn hạn hiện tại là bao nhiêu?"],
  });
  expect(abstention.responseMode).toBe("abstention");
  expect(abstention.suggestedQuestions).toHaveLength(2);

  // Fallback inference for legacy turns without response_mode
  expect(parseChatAnswer({ summary: "Top 2", table: [{ a: 1 }, { a: 2 }] }).responseMode).toBe("ranking_table");

  // Supported fallback questions (no unsupported OTIF)
  const khoChips = buildQuickAskChips("quan_ly_kho", null);
  expect(khoChips.join(" ")).not.toContain("OTIF");
});
```

- [ ] **Step 2: Run frontend test to verify failure**

Run: `npm.cmd --prefix v2/web run test -- --run`
Expected: FAIL

- [ ] **Step 3: Implement `types.ts`, `chatAndAdminHelpers.ts`, and 5-mode adaptive UI in `ChatPage.tsx`**

- [ ] **Step 4: Run frontend unit tests & production build**

Run: `npm.cmd --prefix v2/web run test -- --run && npm.cmd --prefix v2/web run build`
Expected: PASS (`0` TypeScript/Vite errors)

- [ ] **Step 5: Commit**

```bash
git add v2/web/src/lib/types.ts v2/web/src/pages/chatAndAdminHelpers.ts v2/web/src/pages/ChatPage.tsx v2/web/src/pages/__tests__/chat_and_admin.test.ts
git commit -m "feat(v2-web): implement 5-mode adaptive rendering, progressive disclosure, and CSV export in ChatPage"
```

---

### Task 4: End-to-End Integration Suite Across All 5 Modes (`/v1/chat`)

**Files:**
- Create: `v2/tests/integration/test_adaptive_five_modes_e2e.py`

**Interfaces:**
- Consumes: FastAPI `/v1/chat` (`v2/app/api/main.py`) and `build_v2_graph` / `build_analytical_graph`

- [ ] **Step 1: Create `v2/tests/integration/test_adaptive_five_modes_e2e.py` covering all 5 modes end-to-end through `/v1/chat`**
  1. Mode 1 (`alert_triage`): `"Những chỉ số nào đang có cảnh báo nghiêm trọng?"` as `ceo` returns `response_mode == "alert_triage"`, `ty_le_su_dung_han_muc` in `answer["table"]`, `answer["trend"] is None`, and `dong_tien_ra` NOT in `answer["table"]`.
  2. Mode 2 (`scalar_fact`): `"Tổng dư nợ ngắn hạn tại các ngân hàng hiện tại là bao nhiêu?"` as `ceo` returns `response_mode == "scalar_fact"` and non-empty `answer["figures"]`.
  3. Mode 3 (`ranking_table`): `"Top 10 mã hàng tồn theo giá trị"` as `quan_ly_kho` returns `response_mode == "ranking_table"`, `len(answer["table"]) == 10`, `answer["trend"] is None`, and `answer["explanation"] is None`.
  4. Mode 4 (`kpi_deep_dive`): `"Phân tích xu hướng tỷ lệ sử dụng hạn mức tín dụng hiện nay và đề xuất xử lý?"` as `ceo` returns `response_mode == "kpi_deep_dive"`, `answer["trend"]` populated with `related_kpis`, and `answer["advice"]` populated.
  5. Mode 5 (`abstention`): `"Top 10 nhân viên kinh doanh có doanh số cao nhất"` as `ceo` returns `response_mode == "abstention"` and non-empty `answer["suggested_questions"]`.

- [ ] **Step 2: Run new E2E test suite & full regression verification**

Run: `pytest -q v2/tests/integration/test_adaptive_five_modes_e2e.py` and full `pytest -q` in `v2/`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add v2/tests/integration/test_adaptive_five_modes_e2e.py
git commit -m "test(v2-chat): add end-to-end integration tests for all 5 adaptive response modes"
```
