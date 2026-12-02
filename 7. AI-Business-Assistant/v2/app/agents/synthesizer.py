"""Synthesizer Agent for Composite Typed Responses, Figure Provenance, and Numerical Grounding.

Specifications:
- Spec Phần II §6.4 (Answer & Figure contracts)
- TC-T3-13: Strict Figure provenance checking against execution logs
- M-08 = 0%: Block ungrounded numbers, fallback to deterministic summary
- Review Focus #2: LangGraph node isolation
"""

from datetime import date, datetime
from decimal import Decimal
import re
from typing import Any, Callable, Literal

from app.agents.advisor import MANDATORY_DISCLAIMER
from app.agents.explainer import format_metric_value
from app.agents.grounding import verify_numerical_grounding
from app.agents.llm_text import TextLLMClient, create_text_llm_client
from app.agents.models import Advice, Answer, Explanation, Figure, Source, Trend
from app.core.config import Settings, get_settings
from app.knowledge.loader import get_business_actions, get_kpi, load_role_profiles
from app.orchestration.state import ChatState, ResponseMode


_METRIC_COLUMN_LABELS: dict[str, tuple[str, str]] = {
    "chenh_lech_phai_thu_phai_tra": ("Chênh lệch (Phải thu - Phải trả)", "VNĐ"),
    "total_value": ("Giá trị tồn kho", "VNĐ"),
    "gia_tri_phai_thu": ("Giá trị phải thu", "VNĐ"),
    "gia_tri_phai_tra": ("Giá trị phải trả", "VNĐ"),
    "du_no_goc": ("Dư nợ gốc", "VNĐ"),
    "han_muc_duoc_cap": ("Hạn mức được cấp", "VNĐ"),
    "tong_tien_gui": ("Tổng tiền gửi", "VNĐ"),
    "ending_debit_balance": ("Số dư nợ cuối kỳ", "VNĐ"),
    "ending_credit_balance": ("Số dư có cuối kỳ", "VNĐ"),
    "remaining_principal": ("Dư nợ gốc còn lại", "VNĐ"),
    "deposit_amount": ("Số tiền gửi", "VNĐ"),
    "remaining_value": ("Giá trị còn lại", "VNĐ"),
    "quantity": ("Số lượng", ""),
    "sku_count": ("Số mã hàng", "mã"),
    "so_hop_dong": ("Số hợp đồng", "hợp đồng"),
    "max_overdue_days": ("Số ngày quá hạn tối đa", "ngày"),
}

_LABEL_COLUMN_PRIORITY: tuple[str, ...] = (
    "product_name",
    "partner_name",
    "warehouse_name",
    "bank_name",
    "product_code",
    "partner_code",
    "warehouse_code",
    "contract_no",
    "passbook_no",
)

_PRIMARY_METRIC_PRIORITY: tuple[str, ...] = (
    "total_value",
    "gia_tri_phai_thu",
    "gia_tri_phai_tra",
    "du_no_goc",
    "tong_tien_gui",
    "han_muc_duoc_cap",
    "ending_debit_balance",
    "ending_credit_balance",
    "remaining_principal",
    "deposit_amount",
    "remaining_value",
    "quantity",
)


def _normalize_cell_value(val: Any) -> Any:
    """Convert SQLAlchemy/Python types into JSON-safe primitives."""
    if isinstance(val, bool) or val is None:
        return val
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (datetime, date)):
        return val.isoformat()
    if isinstance(val, (str, int, float)):
        return val
    return str(val)


def _normalize_table_rows(rows: list[dict[str, Any]], max_rows: int = 50) -> list[dict[str, Any]]:
    """Normalize SQL result rows into JSON-safe dicts capped at max_rows."""
    normalized: list[dict[str, Any]] = []
    for row in rows[:max_rows]:
        if isinstance(row, dict):
            normalized.append({k: _normalize_cell_value(v) for k, v in row.items()})
    return normalized


def _extract_row_label(row: dict[str, Any]) -> str:
    """Extract a human-readable entity label from a multi-row result dict."""
    for col in _LABEL_COLUMN_PRIORITY:
        val = row.get(col)
        if isinstance(val, str) and val.strip():
            return val.strip()
    for col, val in row.items():
        if (
            isinstance(val, str)
            and val.strip()
            and col not in ("record_type", "rn", "account_no", "unit", "as_of_date")
        ):
            return val.strip()
    return ""


def _resolve_metric_meta(
    col: str,
    row: dict[str, Any],
    kpi_keys: list[str],
) -> tuple[str, str]:
    """Resolve display name and unit for a numeric SQL column."""
    try:
        kpi_def = get_kpi(col)
        return kpi_def.ten, kpi_def.don_vi
    except Exception:
        pass

    if kpi_keys and len(row) == 1:
        try:
            kpi_def = get_kpi(kpi_keys[0])
            return kpi_def.ten, kpi_def.don_vi
        except Exception:
            pass

    if col in _METRIC_COLUMN_LABELS:
        name, unit = _METRIC_COLUMN_LABELS[col]
        if col == "quantity" and isinstance(row.get("unit"), str) and row["unit"].strip():
            unit = row["unit"].strip()
        return name, unit

    return col.replace("_", " ").title(), ""


def _pick_primary_metric_col(row: dict[str, Any], sql_str: str | None) -> str | None:
    """Pick the primary numeric metric column for multi-row ranking summaries."""
    sql_upper = (sql_str or "").upper()
    if "ORDER BY QUANTITY" in sql_upper and isinstance(row.get("quantity"), (int, float)) and not isinstance(row.get("quantity"), bool):
        return "quantity"

    for col in _PRIMARY_METRIC_PRIORITY:
        val = row.get(col)
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            return col

    for col, val in row.items():
        if isinstance(val, (int, float)) and not isinstance(val, bool) and col not in ("rn", "id"):
            return col
    return None


def verify_figure_provenance(
    figures: list[Figure],
    valid_query_ids: set[str],
) -> tuple[list[Figure], list[str]]:
    """Verify that every Figure's source_query_id exists in execution logs.

    TC-T3-13: Figures referencing fake/unexecuted query IDs (e.g. 'sql-fake999')
    are stripped and 'UNVERIFIED_FIGURE_STRIPPED' is added to warnings.
    """
    verified: list[Figure] = []
    warnings: list[str] = []

    for fig in figures:
        if fig.source_query_id in valid_query_ids:
            verified.append(fig)
        else:
            warnings.append("UNVERIFIED_FIGURE_STRIPPED")

    return verified, warnings


def _get_suggested_questions_for_role(role: str) -> list[str]:
    """Retrieve role-specific suggested questions from role_profiles.yaml."""
    profiles = load_role_profiles()
    profile = profiles.get((role or "").strip().lower())
    if not profile:
        return []
    return list(profile.suggested_questions or [])


def _format_abstention_reason(errors: list[str]) -> str:
    """Format internal abstention/error codes into clean human-readable Vietnamese text."""
    if not errors:
        return "Yêu cầu cần làm rõ thêm thông tin hoặc chưa tìm thấy nguồn dữ liệu phù hợp."

    cleaned_parts: list[str] = []
    for raw_err in errors:
        err = (raw_err or "").strip()
        if not err:
            continue
        if err.startswith("ABSTAIN_UNSUPPORTED_BREAKDOWN:"):
            cleaned_parts.append(
                "Hệ thống hiện chưa hỗ trợ phân tích hoặc xếp hạng theo chiều dữ liệu này trong phạm vi báo cáo chuẩn."
            )
        elif err.startswith("ABSTAIN_LOW_SIMILARITY"):
            cleaned_parts.append(
                "Không tìm thấy chỉ số tài chính hoặc mẫu truy vấn phù hợp với câu hỏi trong hệ thống."
            )
        elif err == "RBAC_DENIED":
            cleaned_parts.append(
                "Vai trò hiện tại không có quyền truy cập vào nhóm dữ liệu hoặc chỉ số này."
            )
        else:
            stripped = re.sub(r"^ABSTAIN_[A-Z0-9_]+(?:\s*\([^)]*\))?:\s*", "", err).strip()
            cleaned_parts.append(stripped or "Dữ liệu hiện tại chưa đủ để trả lời chính xác yêu cầu này.")

    if not cleaned_parts:
        return "Yêu cầu cần làm rõ thêm thông tin hoặc chưa tìm thấy nguồn dữ liệu phù hợp."
    return " ".join(dict.fromkeys(cleaned_parts))


def _build_alert_triage_answer(
    state: ChatState,
    request_id: str,
    warnings: list[str],
) -> Answer:
    """Build structured alert_triage Answer with table rows, Advice objects, and Vietnamese summary."""
    alerts = state.get("alerts") or []
    alert_table: list[dict[str, Any]] = []
    alert_advices: list[Advice] = []
    seen_advice_keys: set[tuple[str, str]] = set()
    alert_lines: list[str] = []
    critical_count = 0
    warning_count = 0

    for a in alerts:
        kpi_key = str(a.get("kpi_key") or "")
        raw_sev = str(a.get("severity") or "canh_bao").strip().lower()
        level: Literal["nghiem_trong", "canh_bao"] = (
            "nghiem_trong" if raw_sev in ("nghiem_trong", "critical") else "canh_bao"
        )
        if level == "nghiem_trong":
            critical_count += 1
        else:
            warning_count += 1

        kpi_name = str(a.get("kpi_name") or "")
        unit = str(a.get("unit") or "")
        threshold_expr = a.get("threshold_expr")
        if not kpi_name or not unit or threshold_expr is None:
            try:
                kpi_def = get_kpi(kpi_key)
                kpi_name = kpi_name or kpi_def.ten
                unit = unit or kpi_def.don_vi
                if threshold_expr is None and kpi_def.nguong:
                    threshold_expr = kpi_def.nguong.get(level)
            except Exception:
                pass
        kpi_name = kpi_name or kpi_key
        nguong_vi_pham = str(
            threshold_expr if threshold_expr is not None else (a.get("threshold") or "")
        )

        authority_role = str(a.get("authority_role") or "")
        actions = list(a.get("actions") or [])
        disclaimer = str(a.get("disclaimer") or MANDATORY_DISCLAIMER)
        if not actions or not authority_role:
            try:
                rule = get_business_actions(kpi_key, level)
                authority_role = authority_role or str(rule.get("authority_role") or "ceo")
                if not actions:
                    actions = list(rule.get("actions") or [])
                disclaimer = str(rule.get("disclaimer") or disclaimer)
            except KeyError:
                authority_role = authority_role or "ceo"

        norm_val = _normalize_cell_value(a.get("value"))
        alert_table.append({
            "kpi_key": kpi_key,
            "ten_chi_so": kpi_name,
            "gia_tri": norm_val,
            "don_vi": unit,
            "nguong_vi_pham": nguong_vi_pham,
            "muc_do": level,
            "tham_quyen": authority_role,
        })

        if actions and (kpi_key, level) not in seen_advice_keys:
            seen_advice_keys.add((kpi_key, level))
            alert_advices.append(
                Advice(
                    kpi_key=kpi_key,
                    level=level,
                    actions=actions,
                    authority_role=authority_role,
                    disclaimer=disclaimer,
                )
            )

        val_display = (
            format_metric_value(float(norm_val), unit)
            if isinstance(norm_val, (int, float)) and not isinstance(norm_val, bool)
            else str(norm_val if norm_val is not None else "N/A")
        )
        sev_label = "NGHIÊM TRỌNG" if level == "nghiem_trong" else "CẢNH BÁO"
        alert_lines.append(
            f"- [{sev_label}] {kpi_name}: {val_display} "
            f"(ngưỡng: {nguong_vi_pham or 'N/A'}, thẩm quyền: {authority_role})"
        )

    if not alerts:
        summary = "Hiện tại không ghi nhận cảnh báo nào đang vượt ngưỡng trong phạm vi phân quyền của bạn."
    else:
        summary = (
            f"Hệ thống ghi nhận {len(alerts)} cảnh báo đang kích hoạt "
            f"({critical_count} nghiêm trọng, {warning_count} cảnh báo):\n"
            + "\n".join(alert_lines)
        )

    return Answer(
        summary=summary,
        figures=[],
        table=alert_table,
        explanation=None,
        trend=None,
        advice=alert_advices,
        sql=None,
        sources=[],
        confidence=0.90,
        warnings=warnings,
        request_id=request_id,
        response_mode="alert_triage",
        suggested_questions=[],
    )


def run_synthesizer(
    state: ChatState,
    llm_client: TextLLMClient | None = None,
    settings: Settings | None = None,
) -> tuple[Answer, list[str]]:
    """Execute response synthesis, strictly validating figures, sources, and numerical grounding."""
    request_id = state.get("request_id") or "req-default"
    sql_state = state.get("sql") or {}
    rag_state = state.get("rag") or {}
    explanation_state = state.get("explanation") or {}
    trend_state = state.get("trend") or {}
    advice_list = state.get("advice") or []
    data_profile = state.get("data_profile", "real")
    kpi_keys = state.get("kpi_keys") or []
    synth_warnings: list[str] = []
    intent = state.get("intent")
    errors = state.get("errors") or []
    warnings = list(dict.fromkeys(state.get("warnings") or []))
    user = state.get("user") or {}
    role = user.get("role", "ceo")

    # Case 1: Blocked intent (TC-T4-04) -> abstention
    if intent == "blocked":
        refusal_reason = (
            _format_abstention_reason(errors)
            if errors
            else "Yêu cầu bị từ chối do vi phạm an toàn hoặc phân quyền."
        )
        summary = refusal_reason if "từ chối" in refusal_reason.lower() else f"Yêu cầu bị từ chối: {refusal_reason}"
        answer = Answer(
            summary=summary,
            figures=[],
            explanation=None,
            trend=None,
            advice=[],
            sql=None,
            sources=[],
            confidence=0.0,
            warnings=warnings,
            request_id=request_id,
            response_mode="abstention",
            suggested_questions=_get_suggested_questions_for_role(role),
        )
        return answer, warnings

    # Case 2: Alert intent -> alert_triage
    if intent == "alert":
        answer = _build_alert_triage_answer(state=state, request_id=request_id, warnings=warnings)
        return answer, warnings

    # Step 1: Collect valid query IDs from execution logs
    valid_query_ids: set[str] = set()
    if sql_state.get("source_query_id"):
        valid_query_ids.add(sql_state["source_query_id"])
    if trend_state.get("source_query_id"):
        valid_query_ids.add(trend_state["source_query_id"])
    for tr in state.get("trace") or []:
        if isinstance(tr, dict) and tr.get("source_query_id"):
            valid_query_ids.add(tr["source_query_id"])

    # Step 2: Extract candidate figures and multi-row table from SQL result rows
    candidate_figures: list[Figure] = []
    table_rows: list[dict[str, Any]] = []
    raw_rows: list[Any] = []
    if sql_state.get("status") == "ok":
        rows = sql_state.get("rows") or []
        if isinstance(rows, list) and rows:
            raw_rows = rows
            is_multi_row = len(rows) > 1
            normalized_rows = _normalize_table_rows(rows, max_rows=50)
            if is_multi_row:
                table_rows = normalized_rows

            first_row = normalized_rows[0] if normalized_rows else None
            if isinstance(first_row, dict):
                top_label = _extract_row_label(first_row) if is_multi_row else ""
                for col, val in first_row.items():
                    if isinstance(val, (int, float)) and not isinstance(val, bool):
                        base_name, unit = _resolve_metric_meta(col, first_row, kpi_keys)
                        if is_multi_row and top_label:
                            name = f"Top 1 ({top_label}) — {base_name}"
                        elif is_multi_row:
                            name = f"Top 1 — {base_name}"
                        else:
                            name = base_name

                        as_of = date(2026, 7, 31) if data_profile == "real" else date.today()
                        candidate_figures.append(
                            Figure(
                                name=name,
                                value=float(val),
                                unit=unit,
                                as_of=as_of,
                                source_query_id=sql_state.get("source_query_id") or "",
                            )
                        )

    # Step 3: Verify provenance (TC-T3-13)
    verified_figures, prov_warnings = verify_figure_provenance(
        figures=candidate_figures,
        valid_query_ids=valid_query_ids,
    )

    # Step 4: Validate sub-agent models
    explanation_obj: Explanation | None = None
    if explanation_state and explanation_state.get("kpi_key"):
        try:
            explanation_obj = Explanation.model_validate(explanation_state)
        except Exception:
            explanation_obj = None

    trend_obj: Trend | None = None
    if trend_state and trend_state.get("kpi_key"):
        try:
            trend_obj = Trend.model_validate(trend_state)
        except Exception:
            trend_obj = None

    advice_objs: list[Advice] = []
    for a in advice_list:
        try:
            advice_objs.append(Advice.model_validate(a))
        except Exception:
            continue

    source_objs: list[Source] = []
    for s in rag_state.get("sources", []):
        try:
            source_objs.append(Source.model_validate(s))
        except Exception:
            continue

    sql_str = sql_state.get("sql")

    # Determine confidence
    if sql_state:
        confidence = float(sql_state.get("confidence", 0.0))
    elif rag_state.get("grounding_ok"):
        confidence = 0.85
    else:
        confidence = 0.0

    if state.get("needs_clarification"):
        confidence = 0.0

    # Step 5: Construct deterministic summary (as fallback or primary)
    cutoff_notice = "chốt ngày 31/07/2026" if data_profile == "real" else "dữ liệu mô phỏng synth"

    if len(table_rows) > 1:
        top_n = min(len(table_rows), 5)
        ranking_items: list[str] = []
        for idx, row in enumerate(table_rows[:top_n], start=1):
            label = _extract_row_label(row) or f"Dòng {idx}"
            metric_col = _pick_primary_metric_col(row, sql_str)
            if metric_col is not None:
                _, metric_unit = _resolve_metric_meta(metric_col, row, kpi_keys)
                formatted_val = format_metric_value(float(row[metric_col]), metric_unit).strip()
                ranking_items.append(f"{idx}. {label} — {formatted_val}")
            else:
                ranking_items.append(f"{idx}. {label}")

        summary_core = (
            f"Theo số liệu từ hệ thống ({cutoff_notice}), kết quả gồm {len(raw_rows)} dòng "
            f"đứng đầu: {'; '.join(ranking_items)}."
        )
    else:
        row_text_items: list[str] = []
        if sql_state.get("status") == "ok":
            rows = sql_state.get("rows") or []
            if isinstance(rows, list) and rows:
                first_r = rows[0]
                if isinstance(first_r, dict):
                    for col, val in first_r.items():
                        if isinstance(val, str) and val.strip() and col not in ("record_type", "rn", "account_no", "item_code", "as_of_date"):
                            row_text_items.append(f"{col.replace('_', ' ').title()}: {val}")

        if verified_figures:
            fig_texts = [f"{f.name}: {format_metric_value(f.value, f.unit)}" for f in verified_figures]
            all_parts = row_text_items + fig_texts
            summary_core = f"Theo số liệu từ hệ thống ({cutoff_notice}), " + ", ".join(all_parts) + "."
        elif row_text_items:
            summary_core = f"Theo số liệu từ hệ thống ({cutoff_notice}), " + ", ".join(row_text_items) + "."
        elif rag_state.get("answer_text"):
            summary_core = rag_state["answer_text"]
        elif state.get("response_mode") == "abstention" and errors:
            summary_core = _format_abstention_reason(errors)
        else:
            summary_core = "Không có số liệu phù hợp với truy vấn."

    if rag_state.get("answer_text") and verified_figures:
        det_summary = f"{summary_core}\n\n{rag_state['answer_text']}"
    else:
        det_summary = summary_core

    # Step 6: LLM Summary Synthesis with Numerical Grounding Check (M-08)
    summary = det_summary
    if llm_client is not None:
        allowed_values: list[float] = [f.value for f in verified_figures]
        if explanation_obj:
            allowed_values.extend(explanation_obj.grounded_values)
        if trend_obj:
            allowed_values.extend([p.value for p in trend_obj.series])
            allowed_values.extend([float(rk.value) for rk in trend_obj.related_kpis])
        for r in sql_state.get("rows", []):
            if isinstance(r, dict):
                for v in r.values():
                    if isinstance(v, (int, float, Decimal)) and not isinstance(v, bool):
                        allowed_values.append(float(v))
        if len(table_rows) > 1:
            allowed_values.append(float(len(raw_rows)))
            allowed_values.extend(float(i) for i in range(1, min(len(table_rows), 5) + 1))

        prompt = (
            f"Tóm tắt kết quả phân tích tài chính ({cutoff_notice}):\n"
            f"Số liệu: {', '.join([f'{f.name}={f.value}' for f in verified_figures])}\n"
            f"Thông tin bổ sung: {det_summary}"
        )
        try:
            llm_text = llm_client.generate_text(
                system_prompt="Bạn là trợ lý AI phân tích tài chính Gỗ Minh Long. Tóm tắt trung thực, tuyệt đối không bịa số.",
                user_prompt=prompt,
            )
            # Numerical grounding verification guard (M-08 = 0%)
            verdict = verify_numerical_grounding(text=llm_text, allowed_values=allowed_values)
            if verdict.ok:
                summary = llm_text
                if data_profile == "real" and verified_figures and "31/07/2026" not in summary:
                    summary = f"Theo số liệu kế toán chốt ngày 31/07/2026: {summary}"
            else:
                synth_warnings.append("UNGROUNDED_NUMBER")
                summary = det_summary
        except Exception:
            summary = det_summary

    # Deduplicate warnings preserving insertion order (Review rule)
    all_warnings = list(
        dict.fromkeys(
            list(state.get("warnings") or []) + prov_warnings + synth_warnings
        )
    )

    if len(table_rows) > 1:
        response_mode: ResponseMode = "ranking_table"
    else:
        response_mode = state.get("response_mode") or "kpi_deep_dive"

    suggested_questions = (
        _get_suggested_questions_for_role(role)
        if response_mode == "abstention"
        else []
    )

    answer = Answer(
        summary=summary,
        figures=verified_figures,
        table=table_rows,
        explanation=explanation_obj,
        trend=trend_obj,
        advice=advice_objs,
        sql=sql_str,
        sources=source_objs,
        confidence=confidence,
        warnings=all_warnings,
        request_id=request_id,
        response_mode=response_mode,
        suggested_questions=suggested_questions,
    )

    return answer, all_warnings


def create_synthesize_node(
    llm_client: TextLLMClient | None = None,
    settings: Settings | None = None,
) -> Callable[[ChatState], dict[str, Any]]:
    """Create a LangGraph node function for synthesize."""

    def synthesize_node(state: ChatState) -> dict[str, Any]:
        answer, warnings = run_synthesizer(
            state=state,
            llm_client=llm_client,
            settings=settings,
        )
        return {
            "answer": answer.model_dump(),
            "warnings": warnings,
            "trace": [
                {
                    "node": "synthesize",
                    "response_mode": answer.response_mode,
                    "confidence": answer.confidence,
                    "figures_count": len(answer.figures),
                    "sources_count": len(answer.sources),
                }
            ],
        }

    return synthesize_node


def create_clarify_node(
    settings: Settings | None = None,
) -> Callable[[ChatState], dict[str, Any]]:
    """Create a LangGraph node function for clarify/abstention when data is missing or confidence is low."""

    def clarify_node(state: ChatState) -> dict[str, Any]:
        errors = state.get("errors") or []
        warnings = list(dict.fromkeys(state.get("warnings") or []))
        user = state.get("user") or {}
        role = user.get("role", "ceo")
        reason = _format_abstention_reason(errors)
        suggested_questions = _get_suggested_questions_for_role(role)

        answer = Answer(
            summary=reason,
            figures=[],
            explanation=None,
            trend=None,
            advice=[],
            sql=(state.get("sql") or {}).get("sql"),
            sources=[],
            confidence=0.0,
            warnings=warnings,
            request_id=state.get("request_id") or "req-clarify",
            response_mode="abstention",
            suggested_questions=suggested_questions,
        )

        return {
            "answer": answer.model_dump(),
            "needs_clarification": True,
            "trace": [{"node": "clarify", "response_mode": "abstention", "reason": reason}],
        }

    return clarify_node
