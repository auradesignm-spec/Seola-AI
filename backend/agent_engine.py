"""
Seola AI (سيولة الذكاء الاصطناعي) — LangGraph + Groq Autonomous Banking Engine
Strict separation: Deterministic Python Baisa arithmetic -> Guardrail-bounded ChatGroq memo/message generation -> Dual HITL halt.
"""

from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, TypedDict

try:
    from langgraph.graph import END, StateGraph
except ImportError:  # pragma: no cover - optional runtime fallback
    END = "__end__"
    StateGraph = None

try:
    from langchain_groq import ChatGroq
except ImportError:  # pragma: no cover
    ChatGroq = None


OMR_QUANT = Decimal("0.001")


def quantize_omr(value: float | str | Decimal) -> Decimal:
    return Decimal(str(value)).quantize(OMR_QUANT, rounding=ROUND_HALF_UP)


def format_omr(value: float | str | Decimal) -> str:
    return f"{quantize_omr(value):,.3f} OMR"


def sha256_digest(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class SeolaAgentState(TypedDict):
    company: dict[str, Any]
    guardrails: dict[str, Any]
    items: list[dict[str, Any]]
    forecast: dict[str, Any]
    rescheduled_bills: list[dict[str, Any]]
    collection_drafts: list[dict[str, Any]]
    proposal: dict[str, Any]


def node_deterministic_liquidity_math(state: SeolaAgentState) -> SeolaAgentState:
    """Node 1: Exact Baisa/DECIMAL(15,3) liquidity calculation with zero LLM math."""
    company = state["company"]
    guardrails = state["guardrails"]
    items = state["items"]

    balance = quantize_omr(company["current_balance_omr"])
    fixed_outflows = Decimal("0.000")
    variable_outflows = Decimal("0.000")
    overdue_receivables = Decimal("0.000")

    for item in items:
        if item["status"] == "PAID":
            continue
        amt = quantize_omr(item["amount_omr"])
        item_type = item["type"]
        if item_type in ("PAYABLE_PAYROLL", "FIXED_EXPENSE") and item["status"] == "PENDING" and item["days_from_now"] <= 15:
            fixed_outflows += amt
        elif item_type in ("PAYABLE_SUPPLIER", "VARIABLE_EXPENSE") and item["status"] == "PENDING" and item["days_from_now"] <= 15:
            variable_outflows += amt
        elif item_type == "RECEIVABLE" and (item["status"] == "OVERDUE" or item["days_from_now"] <= 0):
            overdue_receivables += amt

    total_outflows = fixed_outflows + variable_outflows
    raw_deficit = max(Decimal("0.000"), total_outflows - balance)

    # Optimize free internal liquidity: reschedule penalty-free variable/supplier bills
    deficit_remaining = raw_deficit
    relief = Decimal("0.000")
    rescheduled_bills: list[dict[str, Any]] = []
    delay_days = int(guardrails.get("max_supplier_delay_days", 14))

    if deficit_remaining > 0 and delay_days > 0:
        delayables = sorted(
            [
                i
                for i in items
                if i["type"] in ("PAYABLE_SUPPLIER", "VARIABLE_EXPENSE")
                and i["status"] == "PENDING"
                and i["days_from_now"] <= 15
                and i.get("can_delay_without_penalty", False)
            ],
            key=lambda x: quantize_omr(x["amount_omr"]),
        )
        for bill in delayables:
            if deficit_remaining <= 0:
                break
            amt = quantize_omr(bill["amount_omr"])
            new_days = int(bill["days_from_now"]) + min(delay_days, 15)
            if new_days > 15:
                relief += amt
                deficit_remaining = max(Decimal("0.000"), deficit_remaining - amt)
                rescheduled_bills.append(
                    {
                        "item_id": bill["id"],
                        "counterparty_name_ar": bill["counterparty_name_ar"],
                        "counterparty_name_en": bill["counterparty_name_en"],
                        "amount_omr": float(amt),
                        "original_days_from_now": bill["days_from_now"],
                        "new_days_from_now": new_days,
                        "saved_now_omr": float(amt),
                    }
                )

    max_cap = quantize_omr(guardrails.get("max_auto_loan_omr", 2500.0))
    recommended_loan = min(deficit_remaining, max_cap)
    coverage_pct = (
        round(float((overdue_receivables / recommended_loan) * Decimal("100")), 1)
        if recommended_loan > 0
        else 100.0
    )

    financing_type = (
        "ISLAMIC_MUZN_MURABAHA" if guardrails.get("islamic_muzn_mode", True) else "CONVENTIONAL_NBO"
    )
    apr_bps = Decimal("450") if financing_type == "ISLAMIC_MUZN_MURABAHA" else Decimal("520")
    estimated_fee = (recommended_loan * apr_bps * Decimal("15") / (Decimal("10000") * Decimal("365"))).quantize(
        OMR_QUANT, rounding=ROUND_HALF_UP
    )

    state["forecast"] = {
        "opening_balance_omr": float(balance),
        "fixed_outflows_15d_omr": float(fixed_outflows),
        "variable_outflows_15d_omr": float(variable_outflows),
        "upcoming_outflows_15d_omr": float(total_outflows),
        "overdue_receivables_omr": float(overdue_receivables),
        "raw_deficit_omr": float(raw_deficit),
        "rescheduled_relief_omr": float(relief),
        "net_cash_gap_omr": float(deficit_remaining),
        "recommended_loan_omr": float(recommended_loan),
        "capped_by_guardrail": deficit_remaining > max_cap,
        "invoice_coverage_ratio_pct": coverage_pct,
        "financing_type": financing_type,
        "estimated_fee_omr": float(estimated_fee),
    }
    state["rescheduled_bills"] = rescheduled_bills
    return state


def node_groq_narrative_and_drafts(state: SeolaAgentState) -> SeolaAgentState:
    """Node 2: Guardrail-enforced ChatGroq(llama-3.3-70b-versatile) localized drafting with deterministic fallback."""
    company = state["company"]
    guardrails = state["guardrails"]
    forecast = state["forecast"]

    drafts: list[dict[str, Any]] = []
    if guardrails.get("auto_remind_clients", True):
        for item in state["items"]:
            if item["type"] == "RECEIVABLE" and (item["status"] == "OVERDUE" or item["days_from_now"] <= 0):
                gentle_vip = bool(item.get("is_vip")) and bool(guardrails.get("exclude_vip_from_harsh_reminders", True))
                amt_fmt = format_omr(item["amount_omr"])
                link = item.get("nbo_payment_link") or f"https://pay.nbo.om/sme/{item['id']}"
                drafts.append(
                    {
                        "item_id": item["id"],
                        "counterparty_name_ar": item["counterparty_name_ar"],
                        "counterparty_name_en": item["counterparty_name_en"],
                        "amount_omr": item["amount_omr"],
                        "is_vip": bool(item.get("is_vip")),
                        "tone": "GENTLE_VIP" if gentle_vip else "STANDARD_NBO_LINK",
                        "nbo_payment_link": link,
                        "message_ar": (
                            f"الأفاضل {item['counterparty_name_ar']} المحترمين، نقدر شراكتنا الاستراتيجية. تذكير ودي بخصوص الفاتورة المستحقة بمبلغ {amt_fmt} عبر رابط NBO: {link}"
                            if gentle_vip
                            else f"إشعار سداد آلي من {company['name_ar']}: تستحق عليكم فاتورة بمبلغ {amt_fmt}. يرجى السداد عبر بوابة بنك عمان الوطني: {link}"
                        ),
                        "message_en": (
                            f"Dear valued partner {item['counterparty_name_en']}, courtesy reminder for invoice {amt_fmt} via NBO Link: {link}"
                            if gentle_vip
                            else f"Automated notice from {company['name_en']}: Invoice {amt_fmt} is overdue. Settle via NBO Gateway: {link}"
                        ),
                    }
                )

    loan_fmt = format_omr(forecast["recommended_loan_omr"])
    rec_fmt = format_omr(forecast["overdue_receivables_omr"])
    fee_fmt = format_omr(forecast["estimated_fee_omr"])
    cov_pct = forecast["invoice_coverage_ratio_pct"]

    memo_ar = (
        f"مذكرة ائتمان شرعية (مُزن): يُوصى بتمويل {loan_fmt} مغطى بنسبة {cov_pct:.1f}% بفواتير مستحقة ({rec_fmt}) وهامش ربح {fee_fmt}."
        if forecast["financing_type"] == "ISLAMIC_MUZN_MURABAHA"
        else f"مذكرة ائتمان (NBO): يُوصى بجسر سيولة {loan_fmt} مغطى بنسبة {cov_pct:.1f}% بفواتير ({rec_fmt}) بتكلفة {fee_fmt}."
    )
    memo_en = (
        f"Sharia Credit Memo (Muzn): Recommend {loan_fmt} Commodity Murabaha backed by {cov_pct:.1f}% receivables ({rec_fmt}). Profit: {fee_fmt}."
        if forecast["financing_type"] == "ISLAMIC_MUZN_MURABAHA"
        else f"NBO Credit Memo: Recommend {loan_fmt} working capital bridge backed by {cov_pct:.1f}% receivables ({rec_fmt}). Fee: {fee_fmt}."
    )

    groq_key = os.getenv("GROQ_API_KEY")
    if ChatGroq is not None and groq_key:
        try:
            llm = ChatGroq(model="llama-3.3-70b-versatile", temperature=0.1, api_key=groq_key)
            prompt = (
                f"Generate a concise 2-sentence Arabic and English bank credit memo using ONLY these exact numbers: "
                f"Loan={loan_fmt}, Coverage={cov_pct:.1f}%, Receivables={rec_fmt}, Fee={fee_fmt}, Type={forecast['financing_type']}. "
                f"Return JSON with keys credit_memo_ar and credit_memo_en."
            )
            resp = llm.invoke(prompt)
            content = str(resp.content).strip()
            if content.startswith("{"):
                parsed = json.loads(content)
                memo_ar = parsed.get("credit_memo_ar") or memo_ar
                memo_en = parsed.get("credit_memo_en") or memo_en
        except Exception:
            pass

    state["collection_drafts"] = drafts
    state["proposal"] = {
        "id": f"PROP-{company['id']}-{int(datetime.now(timezone.utc).timestamp())}",
        "company_id": company["id"],
        "horizon_days": 15,
        **forecast,
        "owner_status": "PENDING",
        "bank_officer_status": "PENDING",
        "collection_drafts": drafts,
        "rescheduled_bills": state["rescheduled_bills"],
        "credit_memo_ar": memo_ar,
        "credit_memo_en": memo_en,
        "credit_score_band": "A+ (Prime Collateral)" if cov_pct >= 300 else "A (Strong Coverage)",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    return state


def node_human_in_the_loop_halt(state: SeolaAgentState) -> SeolaAgentState:
    """Node 3: Mandatory Dual Human-in-the-Loop Pause Gate (never auto-disburses)."""
    return state


def run_seola_graph(company: dict[str, Any], guardrails: dict[str, Any], items: list[dict[str, Any]]) -> dict[str, Any]:
    initial_state: SeolaAgentState = {
        "company": company,
        "guardrails": guardrails,
        "items": items,
        "forecast": {},
        "rescheduled_bills": [],
        "collection_drafts": [],
        "proposal": {},
    }

    if StateGraph is not None:
        builder = StateGraph(SeolaAgentState)
        builder.add_node("liquidity_math", node_deterministic_liquidity_math)
        builder.add_node("groq_drafts", node_groq_narrative_and_drafts)
        builder.add_node("hitl_gate", node_human_in_the_loop_halt)
        builder.set_entry_point("liquidity_math")
        builder.add_edge("liquidity_math", "groq_drafts")
        builder.add_edge("groq_drafts", "hitl_gate")
        builder.add_edge("hitl_gate", END)
        graph = builder.compile()
        result = graph.invoke(initial_state)
        return result["proposal"]

    s1 = node_deterministic_liquidity_math(initial_state)
    s2 = node_groq_narrative_and_drafts(s1)
    s3 = node_human_in_the_loop_halt(s2)
    return s3["proposal"]
