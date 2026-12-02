"""LangGraph StateGraph orchestration pipeline."""

from collections.abc import Callable
import logging
import re
import time
from typing import Any

from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
import sqlalchemy as sa
from sqlalchemy.engine import Engine

from app.agents.intent import classify_intent_heuristic, classify_response_mode, remove_accents
from app.orchestration.routing import (
    route_after_confidence,
    route_after_intent,
    route_after_join,
)
from app.orchestration.state import ChatState, Intent

logger = logging.getLogger(__name__)

_ALERT_SEVERITY_RANK: dict[str, int] = {
    "nghiem_trong": 2,
    "critical": 2,
    "canh_bao": 1,
    "warning": 1,
}


def _default_guard_input(state: ChatState) -> dict[str, Any]:
    return {}


def _default_resolve_context(state: ChatState) -> dict[str, Any]:
    query = state.get("query", "")
    return {"standalone_query": state.get("standalone_query", query)}


def _default_classify_intent(state: ChatState) -> dict[str, Any]:
    query = state.get("standalone_query") or state.get("query") or ""
    if state.get("intent"):
        intent = state["intent"]
        response_mode = state.get("response_mode") or classify_response_mode(query, intent)
        return {"intent": intent, "response_mode": response_mode}
    user = state.get("user") or {}
    role = user.get("role", "ceo")
    intent = classify_intent_heuristic(query, role=role)
    return {
        "intent": intent,
        "response_mode": classify_response_mode(query, intent),
    }


def _default_sql_lookup(state: ChatState) -> dict[str, Any]:
    return {}


def _default_rag_lookup(state: ChatState) -> dict[str, Any]:
    return {}


def _default_alert_summary(state: ChatState) -> dict[str, Any]:
    return {}


def _default_join(state: ChatState) -> dict[str, Any]:
    """Node gom nhánh song song (Review Focus #5).

    Returns an empty update so LangGraph synchronizes all incoming parallel
    branches while fully preserving existing state (e.g. sql, rag).
    """
    return {}


def _default_explain(state: ChatState) -> dict[str, Any]:
    return {}


def _default_trend(state: ChatState) -> dict[str, Any]:
    return {}


def _default_advise(state: ChatState) -> dict[str, Any]:
    return {}


def _default_confidence_gate(state: ChatState) -> dict[str, Any]:
    return {}


def _default_clarify(state: ChatState) -> dict[str, Any]:
    return {}


def _default_synthesize(state: ChatState) -> dict[str, Any]:
    return {}


def _default_guard_output(state: ChatState) -> dict[str, Any]:
    return {}


DEFAULT_NODES: dict[str, Callable[[ChatState], dict[str, Any]]] = {
    "guard_input": _default_guard_input,
    "resolve_context": _default_resolve_context,
    "classify_intent": _default_classify_intent,
    "sql_lookup": _default_sql_lookup,
    "rag_lookup": _default_rag_lookup,
    "alert_summary": _default_alert_summary,
    "join": _default_join,
    "explain": _default_explain,
    "trend": _default_trend,
    "advise": _default_advise,
    "confidence_gate": _default_confidence_gate,
    "clarify": _default_clarify,
    "synthesize": _default_synthesize,
    "guard_output": _default_guard_output,
}


def wrap_node_with_trace(
    node_name: str,
    fn: Callable[[ChatState], dict[str, Any]],
) -> Callable[[ChatState], dict[str, Any]]:
    """Wrap a node callable to measure execution latency and guarantee trace logging."""

    def traced_node(state: ChatState) -> dict[str, Any]:
        t0 = time.perf_counter()
        try:
            res = fn(state) or {}
            elapsed_ms = (time.perf_counter() - t0) * 1000.0

            node_traces = res.get("trace")
            if isinstance(node_traces, list):
                found = False
                for tr in node_traces:
                    if isinstance(tr, dict):
                        # Normalize node name if internal agent used alternate label (e.g. advisor -> advise)
                        if tr.get("node") == "advisor" and node_name == "advise":
                            tr["node"] = "advise"
                        if tr.get("node") == node_name:
                            tr["latency_ms"] = round(elapsed_ms, 2)
                            found = True
                        elif "latency_ms" not in tr:
                            tr["latency_ms"] = round(elapsed_ms, 2)
                if not found:
                    node_traces.append({"node": node_name, "latency_ms": round(elapsed_ms, 2)})
            else:
                res["trace"] = [{"node": node_name, "latency_ms": round(elapsed_ms, 2)}]

            return res
        except Exception as e:
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            return {
                "errors": [f"{node_name} error: {e}"],
                "trace": [{"node": node_name, "latency_ms": round(elapsed_ms, 2), "status": "error"}],
            }

    return traced_node


def create_resolve_context_node(
    session_store: Any = None,
    text_llm_client: Any = None,
) -> Callable[[ChatState], dict[str, Any]]:
    """Create a LangGraph node that resolves multi-turn follow-up context."""
    from app.memory.followup import resolve_followup_query

    def resolve_context_node(state: ChatState) -> dict[str, Any]:
        session_id = state.get("session_id")
        user = state.get("user") or {}
        user_id = user.get("id", "default_user")
        data_profile = state.get("data_profile", "real")
        query = state.get("query", "")

        history = []
        if session_store and session_id:
            try:
                history = session_store.get_history(session_id=session_id, user_id=user_id, n=5)
            except Exception:
                history = []

        standalone_q, is_fu, cues = resolve_followup_query(
            query=query,
            history=history,
            data_profile=data_profile,
            llm_client=text_llm_client,
        )

        return {
            "standalone_query": standalone_q,
            "trace": [{
                "node": "resolve_context",
                "is_followup": is_fu,
                "cues": cues,
            }],
        }

    return resolve_context_node


def create_classify_intent_node(
    intent_llm_client: Any = None,
) -> Callable[[ChatState], dict[str, Any]]:
    """Create a LangGraph node that classifies intent using LLM or heuristic fallback."""
    from app.agents.intent import classify_intent, classify_response_mode

    def classify_intent_node(state: ChatState) -> dict[str, Any]:
        query = state.get("standalone_query") or state.get("query") or ""
        if state.get("intent"):
            intent = state["intent"]
            response_mode = state.get("response_mode") or classify_response_mode(query, intent)
            return {
                "intent": intent,
                "response_mode": response_mode,
                "trace": [{"node": "classify_intent", "intent": intent, "response_mode": response_mode}],
            }

        user = state.get("user") or {}
        role = user.get("role", "ceo")

        intent, errors = classify_intent(query=query, role=role, llm_client=intent_llm_client)
        response_mode = classify_response_mode(query, intent)
        update: dict[str, Any] = {
            "intent": intent,
            "response_mode": response_mode,
            "trace": [{"node": "classify_intent", "intent": intent, "response_mode": response_mode}],
        }
        if errors:
            update["errors"] = errors
        return update

    return classify_intent_node


def _normalize_alert_severity(severity: str | None) -> str:
    """Normalize alert severity strings to canonical Vietnamese levels."""
    s = (severity or "canh_bao").strip().lower()
    if s in ("nghiem_trong", "critical"):
        return "nghiem_trong"
    if s in ("canh_bao", "warning"):
        return "canh_bao"
    return s


def _merge_alert_item(by_kpi: dict[str, dict[str, Any]], item: dict[str, Any]) -> None:
    """Merge an alert dict into by_kpi, deduplicating by kpi_key and preferring nghiem_trong > canh_bao."""
    kpi_key = item["kpi_key"]
    existing = by_kpi.get(kpi_key)
    if existing is None:
        by_kpi[kpi_key] = item
        return

    new_rank = _ALERT_SEVERITY_RANK.get(item.get("severity", ""), 0)
    old_rank = _ALERT_SEVERITY_RANK.get(existing.get("severity", ""), 0)
    if new_rank > old_rank:
        if existing.get("id") is not None and item.get("id") is None:
            item["id"] = existing["id"]
        if existing.get("rule_id") is not None and item.get("rule_id") is None:
            item["rule_id"] = existing["rule_id"]
        by_kpi[kpi_key] = item
    elif new_rank == old_rank and item.get("source") == "live_scan":
        if existing.get("id") is not None:
            item["id"] = existing["id"]
        if existing.get("rule_id") is not None:
            item["rule_id"] = existing["rule_id"]
        by_kpi[kpi_key] = item


def create_alert_summary_node(
    app_engine: Engine | None = None,
    ro_engine: Engine | None = None,
    settings: Any = None,
) -> Callable[[ChatState], dict[str, Any]]:
    """Create a LangGraph node that combines RBAC-filtered app.alert_event rows with live KPI threshold scans."""
    from app.agents.advisor import MANDATORY_DISCLAIMER, evaluate_kpi_threshold_level
    from app.agents.explainer import format_metric_value
    from app.core.security import can_access_kpi, get_allowed_views
    from app.knowledge.loader import get_business_actions, get_kpi, load_golden_queries, load_kpis
    from app.sql.executor import execute_validated_sql
    from app.sql.validator import validate
    import db.apply_db as apply_db

    def _resolve_advice_meta(kpi_key: str, severity: str) -> tuple[str | None, list[str], str]:
        try:
            rule = get_business_actions(kpi_key, severity)
            return (
                rule.get("authority_role"),
                list(rule.get("actions") or []),
                rule.get("disclaimer", MANDATORY_DISCLAIMER),
            )
        except KeyError:
            return None, [], MANDATORY_DISCLAIMER

    def alert_summary_node(state: ChatState) -> dict[str, Any]:
        user = state.get("user") or {}
        role = user.get("role", "ceo")
        data_profile = state.get("data_profile", "real")
        allowed_views = get_allowed_views(role)
        by_kpi: dict[str, dict[str, Any]] = {}

        # 1. Fetch unacknowledged rows from app.alert_event, strictly filtered by can_access_kpi
        try:
            target_app_engine = app_engine
            if target_app_engine is None:
                app_uri = settings.get_app_uri(profile=data_profile) if settings else None
                target_app_engine = apply_db.get_app_engine(app_uri=app_uri, profile=data_profile)

            stmt = sa.text("""
                SELECT id, rule_id, kpi_key, severity, message, value, threshold, created_at
                FROM app.alert_event
                WHERE is_acknowledged = FALSE
                ORDER BY created_at DESC;
            """)
            with target_app_engine.connect() as conn:
                rows = conn.execute(stmt).fetchall()

            for r in rows:
                if not can_access_kpi(role, r.kpi_key):
                    continue
                sev = _normalize_alert_severity(getattr(r, "severity", None))
                kpi_name = r.kpi_key
                unit = ""
                threshold_expr = str(getattr(r, "threshold", "") or "")
                try:
                    kpi_def = get_kpi(r.kpi_key)
                    kpi_name = kpi_def.ten
                    unit = kpi_def.don_vi
                    if not threshold_expr and kpi_def.nguong:
                        threshold_expr = str(kpi_def.nguong.get(sev, ""))
                except KeyError:
                    pass
                authority_role, actions, disclaimer = _resolve_advice_meta(r.kpi_key, sev)
                _merge_alert_item(
                    by_kpi,
                    {
                        "id": getattr(r, "id", None),
                        "rule_id": getattr(r, "rule_id", None),
                        "kpi_key": r.kpi_key,
                        "kpi_name": kpi_name,
                        "unit": unit,
                        "severity": sev,
                        "message": getattr(r, "message", ""),
                        "value": getattr(r, "value", None),
                        "threshold": getattr(r, "threshold", None),
                        "threshold_expr": threshold_expr,
                        "authority_role": authority_role,
                        "actions": actions,
                        "disclaimer": disclaimer,
                        "source": "db",
                    },
                )
        except Exception as exc:
            logger.warning("alert_summary failed querying app.alert_event: %s", exc)

        # 2. Live scan of all RBAC-accessible KPIs with non-empty threshold definitions
        if allowed_views:
            try:
                target_ro_engine = ro_engine
                if target_ro_engine is None:
                    ro_uri = settings.get_ro_uri(profile=data_profile) if settings else None
                    target_ro_engine = apply_db.get_ro_engine(ro_uri=ro_uri, profile=data_profile)

                kpis = load_kpis()
                golden_queries = load_golden_queries()
                gq_by_id = {gq.id: gq for gq in golden_queries}
                gq_by_kpi = {gq.kpi_key: gq for gq in golden_queries if gq.kpi_key}

                for kpi_key, kpi_def in kpis.items():
                    if not kpi_def.nguong or not can_access_kpi(role, kpi_key):
                        continue
                    gq = gq_by_id.get(kpi_def.golden_ref) or gq_by_kpi.get(kpi_key)
                    if not gq or not gq.sql_text.strip():
                        continue
                    try:
                        validated_sql = validate(gq.sql_text, allowed_tables=allowed_views)
                        exec_res = execute_validated_sql(
                            validated_sql,
                            profile=data_profile,
                            engine=target_ro_engine,
                        )
                        if exec_res.status != "ok" or not exec_res.rows:
                            continue
                        first_row = exec_res.rows[0]
                        if gq.value_column and gq.value_column in first_row:
                            val_raw = first_row[gq.value_column]
                        else:
                            val_raw = next(iter(first_row.values()), None)
                        if val_raw is None or isinstance(val_raw, bool):
                            continue
                        val = float(val_raw)
                        level = evaluate_kpi_threshold_level(kpi_key, val)
                        if level is None:
                            continue
                        threshold_expr = str(kpi_def.nguong.get(level, ""))
                        authority_role, actions, disclaimer = _resolve_advice_meta(kpi_key, level)
                        formatted_val = format_metric_value(val, kpi_def.don_vi)
                        level_label = "nghiêm trọng" if level == "nghiem_trong" else "cảnh báo"
                        message = (
                            f"{kpi_def.ten} đạt {formatted_val}, "
                            f"vi phạm ngưỡng {level_label} ({threshold_expr})."
                        )
                        _merge_alert_item(
                            by_kpi,
                            {
                                "id": None,
                                "rule_id": f"LIVE_{kpi_key}",
                                "kpi_key": kpi_key,
                                "kpi_name": kpi_def.ten,
                                "unit": kpi_def.don_vi,
                                "severity": level,
                                "message": message,
                                "value": val,
                                "threshold": threshold_expr,
                                "threshold_expr": threshold_expr,
                                "authority_role": authority_role,
                                "actions": actions,
                                "disclaimer": disclaimer,
                                "source": "live_scan",
                            },
                        )
                    except Exception as exc:
                        logger.warning("alert_summary live scan skipped KPI '%s': %s", kpi_key, exc)
            except Exception as exc:
                logger.warning("alert_summary failed initializing ro_engine for live scan: %s", exc)

        alerts = sorted(
            by_kpi.values(),
            key=lambda a: (-_ALERT_SEVERITY_RANK.get(a.get("severity", ""), 0), a.get("kpi_key", "")),
        )

        # 3. Severity filter based on user query
        raw_query = (state.get("standalone_query") or state.get("query") or "").lower().strip()
        q_unaccent = remove_accents(raw_query)
        wants_all = (
            "tat ca" in q_unaccent
            or "toan bo" in q_unaccent
            or bool(re.search(r"\ball\b", q_unaccent))
        )
        wants_critical_only = (
            not wants_all
            and any(kw in q_unaccent for kw in ("nghiem trong", "khan cap", "critical"))
        )
        if wants_critical_only:
            alerts = [a for a in alerts if a.get("severity") == "nghiem_trong"]

        update: dict[str, Any] = {
            "alerts": alerts,
            "trace": [
                {
                    "node": "alert_summary",
                    "alerts_count": len(alerts),
                    "critical_only_filter": wants_critical_only,
                }
            ],
        }
        if data_profile == "synth":
            update["warnings"] = ["SYNTHETIC_DATA"]
        return update

    return alert_summary_node


def build_graph(
    node_overrides: dict[str, Callable[[ChatState], dict[str, Any]]] | None = None,
) -> CompiledStateGraph:
    """Build and compile the LangGraph StateGraph orchestrator.

    Args:
        node_overrides: Optional mapping of node names to custom callable
          implementations (useful for unit/integration testing individual nodes
          or mocking LLM/DB agent responses).

    Returns:
        CompiledStateGraph runnable.
    """
    overrides = node_overrides or {}
    graph = StateGraph(ChatState)

    # Register nodes
    for name, default_fn in DEFAULT_NODES.items():
        fn = overrides.get(name, default_fn)
        graph.add_node(name, fn)

    # Entry sequence: START -> guard_input -> resolve_context -> classify_intent
    graph.add_edge(START, "guard_input")
    graph.add_edge("guard_input", "resolve_context")
    graph.add_edge("resolve_context", "classify_intent")

    # Intent routing (may branch to parallel [sql_lookup, rag_lookup], or alert, or synthesize)
    graph.add_conditional_edges(
        "classify_intent",
        route_after_intent,
        ["sql_lookup", "rag_lookup", "alert_summary", "synthesize"],
    )

    # Parallel merge into join node
    graph.add_edge("sql_lookup", "join")
    graph.add_edge("rag_lookup", "join")
    graph.add_edge("alert_summary", "join")

    # Routing after join (parallel explain & trend if KPI keys, else direct to confidence gate)
    graph.add_conditional_edges(
        "join",
        route_after_join,
        ["explain", "trend", "confidence_gate"],
    )

    # explain and trend both merge into advise
    graph.add_edge("explain", "advise")
    graph.add_edge("trend", "advise")
    graph.add_edge("advise", "confidence_gate")

    # Confidence gate routing: clarify or synthesize
    graph.add_conditional_edges(
        "confidence_gate",
        route_after_confidence,
        ["clarify", "synthesize"],
    )

    # Exit sequence: clarify/synthesize -> guard_output -> END
    graph.add_edge("clarify", "guard_output")
    graph.add_edge("synthesize", "guard_output")
    graph.add_edge("guard_output", END)

    return graph.compile()


def build_sql_graph(
    llm_client: Any = None,
    settings: Any = None,
    node_overrides: dict[str, Callable[[ChatState], dict[str, Any]]] | None = None,
) -> CompiledStateGraph:
    """Build LangGraph state graph wiring real/mock SQLAgent node and confidence gate node.

    Args:
        llm_client: Optional SqlLLMClient instance.
        settings: Optional Settings instance.
        node_overrides: Optional node overrides.
    """
    from app.agents.sql_agent import confidence_gate_node, create_sql_lookup_node

    overrides: dict[str, Callable[[ChatState], dict[str, Any]]] = {
        "sql_lookup": create_sql_lookup_node(llm_client=llm_client, settings=settings),
        "confidence_gate": confidence_gate_node,
    }
    if node_overrides:
        overrides.update(node_overrides)

    return build_graph(node_overrides=overrides)


def build_analytical_graph(
    sql_llm_client: Any = None,
    text_llm_client: Any = None,
    rag_retriever: Any = None,
    settings: Any = None,
    node_overrides: dict[str, Callable[[ChatState], dict[str, Any]]] | None = None,
    app_engine: Engine | None = None,
    ro_engine: Engine | None = None,
) -> CompiledStateGraph:
    """Build LangGraph StateGraph wiring all T2-RAG and T3 analytical agents into a composite pipeline.

    Wired Agents:
    - classify_intent: intent routing using classify_intent_heuristic
    - sql_lookup: SQLAgent pipeline node
    - rag_lookup: RAGAgent semantic retrieval node
    - alert_summary: live RBAC-filtered KPI threshold & app.alert_event triage node
    - explain: ExplainerAgent KPI narrative node
    - trend: TrendAnalystAgent time-series anomaly node
    - advise: DecisionAdvisorAgent recommendation node
    - confidence_gate: confidence validation node
    - clarify: clarification node for low confidence / missing data
    - synthesize: SynthesizerAgent composite typed Answer node

    Preserves existing build_graph() and build_sql_graph() without regressions.
    """
    from app.agents.advisor import create_advise_node
    from app.agents.explainer import create_explain_node
    from app.agents.rag_agent import create_rag_lookup_node
    from app.agents.sql_agent import confidence_gate_node, create_sql_lookup_node
    from app.agents.synthesizer import create_clarify_node, create_synthesize_node
    from app.agents.trend_agent import create_trend_node

    overrides: dict[str, Callable[[ChatState], dict[str, Any]]] = {
        "sql_lookup": create_sql_lookup_node(llm_client=sql_llm_client, settings=settings),
        "rag_lookup": create_rag_lookup_node(retriever=rag_retriever, llm_client=text_llm_client),
        "alert_summary": create_alert_summary_node(
            app_engine=app_engine,
            ro_engine=ro_engine,
            settings=settings,
        ),
        "explain": create_explain_node(llm_client=text_llm_client),
        "trend": create_trend_node(),
        "advise": create_advise_node(llm_client=text_llm_client),
        "confidence_gate": confidence_gate_node,
        "clarify": create_clarify_node(settings=settings),
        "synthesize": create_synthesize_node(llm_client=text_llm_client, settings=settings),
    }
    if node_overrides:
        overrides.update(node_overrides)

    return build_graph(node_overrides=overrides)


def build_v2_graph(
    sql_llm_client: Any = None,
    text_llm_client: Any = None,
    intent_llm_client: Any = None,
    rag_retriever: Any = None,
    session_store: Any = None,
    app_engine: Engine | None = None,
    settings: Any = None,
    node_overrides: dict[str, Callable[[ChatState], dict[str, Any]]] | None = None,
    ro_engine: Engine | None = None,
) -> CompiledStateGraph:
    """Build the production full-orchestrator LangGraph pipeline wiring all 14 nodes with latency tracing.

    Nodes:
    1. guard_input: blocks destructive DML/DDL, prompt injection, and RBAC violations
    2. resolve_context: resolves multi-turn follow-up and standalone queries
    3. classify_intent: routes to sql_only, rag_only, both, alert, or blocked
    4. sql_lookup: SQL generation, repair, and execution pipeline
    5. rag_lookup: hybrid semantic/keyword knowledge retrieval
    6. alert_summary: active threshold/anomaly alerts filtered by RBAC
    7. join: deterministic merge point for parallel branches
    8. explain: KPI narrative generation
    9. trend: historical time-series anomaly detection
    10. advise: CFO actionable recommendations
    11. confidence_gate: confidence routing threshold gate
    12. clarify: structured clarification requests for low confidence
    13. synthesize: composite typed response synthesis with numerical grounding
    14. guard_output: credential/internal schema sanitization and synthetic markers
    """
    from app.agents.advisor import create_advise_node
    from app.agents.explainer import create_explain_node
    from app.agents.rag_agent import create_rag_lookup_node
    from app.agents.sql_agent import confidence_gate_node, create_sql_lookup_node
    from app.agents.synthesizer import create_clarify_node, create_synthesize_node
    from app.agents.trend_agent import create_trend_node
    from app.orchestration.guards import create_guard_input_node, create_guard_output_node

    overrides = node_overrides or {}

    raw_nodes: dict[str, Callable[[ChatState], dict[str, Any]]] = {
        "guard_input": create_guard_input_node(),
        "resolve_context": create_resolve_context_node(session_store=session_store, text_llm_client=text_llm_client),
        "classify_intent": create_classify_intent_node(intent_llm_client=intent_llm_client),
        "sql_lookup": create_sql_lookup_node(llm_client=sql_llm_client, settings=settings),
        "rag_lookup": create_rag_lookup_node(retriever=rag_retriever, llm_client=text_llm_client),
        "alert_summary": create_alert_summary_node(
            app_engine=app_engine,
            ro_engine=ro_engine,
            settings=settings,
        ),
        "join": _default_join,
        "explain": create_explain_node(llm_client=text_llm_client),
        "trend": create_trend_node(),
        "advise": create_advise_node(llm_client=text_llm_client),
        "confidence_gate": confidence_gate_node,
        "clarify": create_clarify_node(settings=settings),
        "synthesize": create_synthesize_node(llm_client=text_llm_client, settings=settings),
        "guard_output": create_guard_output_node(),
    }

    traced_overrides: dict[str, Callable[[ChatState], dict[str, Any]]] = {}
    for name, raw_fn in raw_nodes.items():
        fn_to_use = overrides.get(name, raw_fn)
        traced_overrides[name] = wrap_node_with_trace(name, fn_to_use)

    return build_graph(node_overrides=traced_overrides)
