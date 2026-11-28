"""
Seola AI (سيولة الذكاء الاصطناعي) — FastAPI Backend Service
Exposes single-screen autonomous banking endpoints for NBO & Muzn Islamic Banking.
"""

from __future__ import annotations

import copy
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from agent_engine import format_omr, quantize_omr, run_seola_graph, sha256_digest

app = FastAPI(title="Seola AI Autonomous Banking API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def create_seed_db() -> dict[str, dict]:
    return {
        "salem-contracting": {
            "company": {
                "id": "salem-contracting",
                "name_ar": "شركة البناء الحديث للمقاولات ش.م.م",
                "name_en": "Salem's Modern Contracting Co. LLC",
                "cr_number": "1482910",
                "current_balance_omr": 2000.000,
                "active_loan_omr": 0.000,
                "active_loan_type": "ISLAMIC_MUZN_MURABAHA",
                "nbo_account_mask": "NBO-OM-••••-4821",
            },
            "guardrails": {
                "company_id": "salem-contracting",
                "max_auto_loan_omr": 2500.000,
                "max_supplier_delay_days": 14,
                "auto_remind_clients": True,
                "exclude_vip_from_harsh_reminders": True,
                "islamic_muzn_mode": True,
                "require_human_approval": True,
            },
            "items": [
                {
                    "id": "INV-SC-101",
                    "company_id": "salem-contracting",
                    "type": "RECEIVABLE",
                    "counterparty_name_ar": "مجموعة صحار للتطوير العقاري (VIP)",
                    "counterparty_name_en": "Sohar Real Estate Development Group (VIP)",
                    "is_vip": True,
                    "amount_omr": 3500.000,
                    "due_date": "2026-11-18",
                    "days_from_now": -10,
                    "status": "OVERDUE",
                    "can_delay_without_penalty": False,
                    "nbo_payment_link": "https://pay.nbo.om/sme/INV-SC-101",
                },
                {
                    "id": "INV-SC-102",
                    "company_id": "salem-contracting",
                    "type": "RECEIVABLE",
                    "counterparty_name_ar": "شركة المروج للمشاريع الهندسية",
                    "counterparty_name_en": "Al Murooj Engineering Projects LLC",
                    "is_vip": False,
                    "amount_omr": 1500.000,
                    "due_date": "2026-11-22",
                    "days_from_now": -6,
                    "status": "OVERDUE",
                    "can_delay_without_penalty": False,
                    "nbo_payment_link": "https://pay.nbo.om/sme/INV-SC-102",
                },
                {
                    "id": "INV-SC-103",
                    "company_id": "salem-contracting",
                    "type": "RECEIVABLE",
                    "counterparty_name_ar": "شركة الباطنة للطاقة والإنشاءات",
                    "counterparty_name_en": "Al Batinah Energy & Construction Co.",
                    "is_vip": False,
                    "amount_omr": 1000.000,
                    "due_date": "2026-11-24",
                    "days_from_now": -4,
                    "status": "OVERDUE",
                    "can_delay_without_penalty": False,
                    "nbo_payment_link": "https://pay.nbo.om/sme/INV-SC-103",
                },
                {
                    "id": "PAY-SC-201",
                    "company_id": "salem-contracting",
                    "type": "PAYABLE_PAYROLL",
                    "counterparty_name_ar": "مسير رواتب الموظفين — نظام حماية الأجور (WPS)",
                    "counterparty_name_en": "Staff Payroll Batch — Oman WPS Compliance",
                    "is_vip": True,
                    "amount_omr": 3500.000,
                    "due_date": "2026-12-08",
                    "days_from_now": 10,
                    "status": "PENDING",
                    "can_delay_without_penalty": False,
                },
                {
                    "id": "SUP-SC-301",
                    "company_id": "salem-contracting",
                    "type": "PAYABLE_SUPPLIER",
                    "counterparty_name_ar": "مؤسسة رمال عُمان لمواد البناء",
                    "counterparty_name_en": "Oman Sands Building Materials Est.",
                    "is_vip": False,
                    "amount_omr": 1500.000,
                    "due_date": "2026-12-10",
                    "days_from_now": 12,
                    "status": "PENDING",
                    "can_delay_without_penalty": True,
                },
            ],
            "proposal": None,
            "audit_logs": [],
        }
    }


DB = create_seed_db()


def append_audit(company_id: str, step: str, summary_ar: str, summary_en: str, payload: dict) -> dict:
    created_at = datetime.now(timezone.utc).isoformat()
    entry = {
        "id": f"AUD-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "company_id": company_id,
        "agent_step": step,
        "summary_ar": summary_ar,
        "summary_en": summary_en,
        "payload": payload,
        "record_hash": sha256_digest({"company_id": company_id, "step": step, "payload": payload, "created_at": created_at}),
        "created_at": created_at,
    }
    DB[company_id]["audit_logs"].insert(0, entry)
    return entry


class AddItemRequest(BaseModel):
    company_id: str
    type: Literal["RECEIVABLE", "PAYABLE_PAYROLL", "PAYABLE_SUPPLIER", "FIXED_EXPENSE", "VARIABLE_EXPENSE"]
    counterparty_name_ar: str
    counterparty_name_en: str
    amount_omr: float = Field(gt=0)
    days_from_now: int = 5
    is_vip: bool = False
    can_delay_without_penalty: bool = False


class ApproveProposalRequest(BaseModel):
    company_id: str
    role: Literal["owner", "bank_officer"]


@app.get("/api/dashboard/{company_id}")
def get_dashboard(company_id: str):
    if company_id not in DB:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    return DB[company_id]


@app.post("/api/add-item")
def add_item(req: AddItemRequest):
    if req.company_id not in DB:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    amt = float(quantize_omr(req.amount_omr))
    item = {
        "id": f"ITEM-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "company_id": req.company_id,
        "type": req.type,
        "counterparty_name_ar": req.counterparty_name_ar,
        "counterparty_name_en": req.counterparty_name_en,
        "is_vip": req.is_vip,
        "amount_omr": amt,
        "due_date": datetime.now(timezone.utc).date().isoformat(),
        "days_from_now": req.days_from_now,
        "status": "OVERDUE" if req.type == "RECEIVABLE" and req.days_from_now <= 0 else "PENDING",
        "can_delay_without_penalty": req.can_delay_without_penalty if req.type in ("PAYABLE_SUPPLIER", "VARIABLE_EXPENSE") else False,
        "nbo_payment_link": f"https://pay.nbo.om/sme/ITEM-{req.company_id}" if req.type == "RECEIVABLE" else None,
    }
    DB[req.company_id]["items"].insert(0, item)
    append_audit(
        req.company_id,
        "LEDGER_ITEM_ADDED",
        f"إضافة بند {req.type} بمبلغ {format_omr(amt)}",
        f"Added {req.type} entry of {format_omr(amt)}",
        {"item_id": item["id"], "amount_omr": format_omr(amt)},
    )
    return DB[req.company_id]


@app.post("/api/run-agent/{company_id}")
def run_agent(company_id: str):
    if company_id not in DB:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    ws = DB[company_id]
    proposal = run_seola_graph(ws["company"], ws["guardrails"], ws["items"])
    ws["proposal"] = proposal
    append_audit(
        company_id,
        "PROPOSAL_GENERATED_HALTED",
        f"تجهيز مقترح تمويل {format_omr(proposal['recommended_loan_omr'])} بانتظار الاعتماد المزدوج",
        f"Staged {format_omr(proposal['recommended_loan_omr'])} bridge proposal at dual HITL gate",
        {"proposal_id": proposal["id"], "recommended_loan_omr": format_omr(proposal["recommended_loan_omr"])},
    )
    return ws


@app.post("/api/approve-proposal/{proposal_id}")
def approve_proposal(proposal_id: str, req: ApproveProposalRequest):
    if req.company_id not in DB:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    ws = DB[req.company_id]
    proposal = ws.get("proposal")
    if not proposal or proposal["id"] != proposal_id:
        raise HTTPException(status_code=404, detail="Proposal not found")

    if req.role == "owner":
        proposal["owner_status"] = "APPROVED"
        append_audit(req.company_id, "OWNER_APPROVED", "موافقة صاحب الشركة", "SME Owner approved", {"proposal_id": proposal_id})
    else:
        proposal["bank_officer_status"] = "APPROVED"
        append_audit(req.company_id, "BANK_OFFICER_APPROVED", "اعتماد موظف ائتمان NBO", "NBO Officer approved", {"proposal_id": proposal_id})

    if proposal["owner_status"] == "APPROVED" and proposal["bank_officer_status"] == "APPROVED":
        loan_amt = quantize_omr(proposal["recommended_loan_omr"])
        ws["company"]["current_balance_omr"] = float(quantize_omr(ws["company"]["current_balance_omr"]) + loan_amt)
        ws["company"]["active_loan_omr"] = float(quantize_omr(ws["company"]["active_loan_omr"]) + loan_amt)
        proposal["owner_status"] = "EXECUTED"
        proposal["bank_officer_status"] = "EXECUTED"
        rescheduled_ids = {b["item_id"] for b in proposal["rescheduled_bills"]}
        for item in ws["items"]:
            if item["id"] in rescheduled_ids:
                item["status"] = "RESCHEDULED"
                item["days_from_now"] += 7
        append_audit(
            req.company_id,
            "EXECUTED_WITH_DUAL_APPROVAL",
            f"صرف فوري لمبلغ {format_omr(loan_amt)} بالاعتماد المزدوج",
            f"Disbursed {format_omr(loan_amt)} with dual oversight approval",
            {"disbursed_omr": format_omr(loan_amt)},
        )
    return ws


@app.post("/api/simulate-repayment/{company_id}")
def simulate_repayment(company_id: str):
    if company_id not in DB:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    ws = DB[company_id]
    receivable = next((i for i in ws["items"] if i["type"] == "RECEIVABLE" and i["status"] != "PAID"), None)
    if not receivable:
        raise HTTPException(status_code=400, detail="No open receivables to settle")

    inv_amt = quantize_omr(receivable["amount_omr"])
    active_loan = quantize_omr(ws["company"]["active_loan_omr"])
    repaid = min(inv_amt, active_loan)
    net_credit = inv_amt - repaid
    ws["company"]["active_loan_omr"] = float(active_loan - repaid)
    ws["company"]["current_balance_omr"] = float(quantize_omr(ws["company"]["current_balance_omr"]) + net_credit)
    receivable["status"] = "PAID"
    append_audit(
        company_id,
        "AUTO_REPAYMENT_EXECUTED",
        f"استرداد تلقائي للبنك {format_omr(repaid)} من فاتورة {format_omr(inv_amt)}",
        f"Auto-repaid {format_omr(repaid)} to NBO from {format_omr(inv_amt)} invoice",
        {"repaid_omr": format_omr(repaid), "net_credited_omr": format_omr(net_credit)},
    )
    return ws


@app.post("/api/reset-demo/{company_id}")
def reset_demo(company_id: str):
    fresh = create_seed_db()
    if company_id not in fresh:
        raise HTTPException(status_code=404, detail="Seed profile not found")
    DB[company_id] = copy.deepcopy(fresh[company_id])
    append_audit(company_id, "CORE_FEED_SYNCED", "إعادة ضبط العرض التجريبي (2,000.000 OMR)", "Reset demo state", {"balance_omr": "2,000.000 OMR"})
    return DB[company_id]
