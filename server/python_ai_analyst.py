"""
Python Financial AI & Anomaly Analysis Engine for Discover Invest Finishing ERP.
Analyzes live ERP data (timesheets, food, transport, M-29, RBP 9720, KS-2, and USO24 snapshot)
using statistical Robust Z-Score (Median + MAD), cross-module leakage rules, and intent-based Q&A.
Zero external API keys required.
"""

import json
import statistics
import sys
from pathlib import Path
from typing import Any


def fmt_uzs(val: float | int) -> str:
    return f"{round(val):,}".replace(",", " ") + " UZS"


def robust_z_scores(values: list[float]) -> tuple[float, float, list[float]]:
    if not values:
        return 0.0, 0.0, []
    med = statistics.median(values)
    abs_devs = [abs(v - med) for v in values]
    mad = statistics.median(abs_devs) if abs_devs else 0.0
    if mad == 0:
        return med, 0.0, [0.0 for _ in values]
    # 0.6745 consistency constant for normal distribution
    scores = [round(0.6745 * (v - med) / mad, 2) for v in values]
    return med, mad, scores


def analyze_erp(db: dict[str, Any], summary: dict[str, Any], uso24: dict[str, Any] | None, question: str, lang: str) -> str:
    q = question.lower()
    projects = db.get("projects_objects", [])
    acts = db.get("reconciliation_acts", [])
    timesheets = db.get("timesheets", [])
    food_orders = db.get("food_orders", [])
    transport_orders = db.get("transport_orders", [])
    materials = db.get("material_requests", [])
    rbp_accounts = db.get("rbp_accounts", [])
    alerts = db.get("ai_audit_alerts", [])

    proj_by_id = {p["id"]: p for p in projects}
    act_by_obj = {a["object_id"]: a for a in acts}

    # 1. Cross-module leakage & anomaly scan
    findings: list[dict[str, Any]] = []

    # A) Ghost workers & unverified timesheets
    pending_ts = [t for t in timesheets if t.get("status") == "SUBMITTED"]
    ghost_total = sum(
        max(0, (t.get("total_workers_reported") or 0) - (t.get("total_workers_verified") or 0))
        for t in timesheets
        if t.get("status") == "HR_APPROVED" and t.get("total_workers_verified") is not None
    )
    if pending_ts:
        pending_fot = sum(
            (t.get("total_workers_reported", 0) * t.get("hours_per_worker", 0) * t.get("avg_hourly_rate", 0))
            + t.get("bonus_fund", 0)
            for t in pending_ts
        )
        findings.append({
            "module": "TABEL",
            "risk": pending_fot,
            "uz": f"Тасдиқланмаган табеллар ({len(pending_ts)} та): тахминий ФОТ {fmt_uzs(pending_fot)} — HR биометрия текшируви кутилмоқда.",
            "en": f"Pending timesheets ({len(pending_ts)}): {fmt_uzs(pending_fot)} awaiting HR biometric verification.",
        })

    # B) Food over-ordering vs HR headcount
    food_anomalies = [f for f in food_orders if f.get("status") == "ANOMALY_FLAGGED" or (f.get("delta_food") or 0) > 0]
    if food_anomalies:
        food_risk = sum(max(0, f.get("delta_food", 0)) * (f.get("portion_price") or 38000) for f in food_anomalies)
        findings.append({
            "module": "FOOD",
            "risk": food_risk,
            "uz": f"Овқат буюртмаси аномалияси ({len(food_anomalies)} та): ортиқча порциялар хавфи {fmt_uzs(food_risk)}.",
            "en": f"Food order anomalies ({len(food_anomalies)}): excess portions exposure {fmt_uzs(food_risk)}.",
        })

    # C) Transport low load-factor (< 60%)
    low_eff_tr = [tr for tr in transport_orders if (tr.get("efficiency_percent") or 100) < 60]
    if low_eff_tr:
        tr_risk = sum(round((tr.get("cost") or 0) * 0.35) + (tr.get("waiting_penalty") or 0) for tr in low_eff_tr)
        findings.append({
            "module": "TRANSPORT",
            "risk": tr_risk,
            "uz": f"Самарасиз транспорт рейслари ({len(low_eff_tr)} та, юкланиш <60%): тежаш мумкин бўлган сумма {fmt_uzs(tr_risk)}.",
            "en": f"Low-efficiency transport ({len(low_eff_tr)} trips <60% load): potential savings {fmt_uzs(tr_risk)}.",
        })

    # D) M-29 over-norm material requests
    over_m29 = [m for m in materials if (m.get("variance_percent") or 0) > 5]
    if over_m29:
        m29_risk = sum(
            max(0, (m.get("requested_quantity", 0) - m.get("normative_limit", 0))) * m.get("unit_price", 0)
            for m in over_m29
        )
        findings.append({
            "module": "M-29",
            "risk": m29_risk,
            "uz": f"М-29 меъёрдан ортиқ материал сўровлари ({len(over_m29)} та): ортиқча сарф хавфи {fmt_uzs(m29_risk)}.",
            "en": f"Over-norm M-29 requests ({len(over_m29)}): excess spend risk {fmt_uzs(m29_risk)}.",
        })

    # E) RBP 9720 unapproved
    unapproved_rbp = [r for r in rbp_accounts if not r.get("approved_by_deputy")]
    if unapproved_rbp:
        rbp_rem = sum(r.get("remaining_balance", 0) for r in unapproved_rbp)
        findings.append({
            "module": "RBP 9720",
            "risk": rbp_rem,
            "uz": f"РБП 9720 тасдиқланмаган ҳисоблар ({len(unapproved_rbp)} та): қолдиқ {fmt_uzs(rbp_rem)}.",
            "en": f"Unapproved RBP 9720 accounts ({len(unapproved_rbp)}): remaining {fmt_uzs(rbp_rem)}.",
        })

    findings.sort(key=lambda x: x["risk"], reverse=True)

    # 2. Cost/m2 Robust Z-Score across active objects
    active_cost_rows = []
    for p in projects:
        act = act_by_obj.get(p["id"])
        area = p.get("completed_area_m2") or 0
        debit = act.get("total_debit", 0) if act else 0
        if area > 0 and debit > 0:
            active_cost_rows.append({
                "code": p.get("code", p["id"]),
                "name": p["name"],
                "cost_m2": debit / area,
                "debit": debit,
                "ks2": act.get("total_credit", 0) if act else 0,
                "saldo": act.get("closing_saldo", 0) if act else 0,
                "match": act.get("three_way_match_rate", 0) if act else 0,
            })

    med_m2, _, z_scores = robust_z_scores([r["cost_m2"] for r in active_cost_rows])
    for r, z in zip(active_cost_rows, z_scores):
        r["z"] = z
    active_cost_rows.sort(key=lambda x: x["cost_m2"], reverse=True)

    # 3. Open alerts + USO24 context
    open_alerts = sorted([a for a in alerts if not a.get("is_resolved")], key=lambda a: a.get("financial_risk_sum", 0), reverse=True)
    uso_line_uz = ""
    uso_line_en = ""
    if uso24 and uso24.get("counts"):
        c = uso24["counts"]
        uso_line_uz = (
            f"- 1C:ERP USO24 базаси: **{c.get('construction_objects', 0)}** та объект, "
            f"**{c.get('stock_items', 0)}** та марказий омбор позицияси, "
            f"**{c.get('material_transfers', 0)}** та сўнгги М-29 кўчириш, "
            f"**{c.get('ks2_realizations', 0)}** та КС-2/Реализация ҳужжати."
        )
        uso_line_en = (
            f"- 1C:ERP USO24 snapshot: **{c.get('construction_objects', 0)}** objects, "
            f"**{c.get('stock_items', 0)}** central stock items, "
            f"**{c.get('material_transfers', 0)}** M-29 transfers, "
            f"**{c.get('ks2_realizations', 0)}** KS-2 documents."
        )

    # Intent-specific section
    intent_lines: list[str] = []
    if any(k in q for k in ["фот", "fot", "табел", "ишчи", "worker"]):
        intent_lines.append(
            f"- **Табел ва ФОТ**: Жами ФОТ **{fmt_uzs(summary.get('total_fot', 0))}**, блокланган сохта ишчилар: **{ghost_total} та**, кутилаётган табеллар: **{len(pending_ts)} та**."
            if lang == "uz"
            else f"- **FOT & Timesheets**: Total FOT **{fmt_uzs(summary.get('total_fot', 0))}**, blocked ghost workers: **{ghost_total}**, pending: **{len(pending_ts)}**."
        )
    if any(k in q for k in ["овқат", "food", "порц"]):
        intent_lines.append(
            f"- **Овқат назорати**: Жами харажат **{fmt_uzs(summary.get('total_food', 0))}**, аномалиялар: **{len(food_anomalies)} та**."
            if lang == "uz"
            else f"- **Catering**: Total spend **{fmt_uzs(summary.get('total_food', 0))}**, anomalies: **{len(food_anomalies)}**."
        )
    if any(k in q for k in ["транспорт", "техник", "рейс", "bus"]):
        intent_lines.append(
            f"- **Транспорт**: Жами харажат **{fmt_uzs(summary.get('total_transport', 0))}**, паст юкланишли рейслар: **{len(low_eff_tr)} та**."
            if lang == "uz"
            else f"- **Transport**: Total spend **{fmt_uzs(summary.get('total_transport', 0))}**, low-efficiency trips: **{len(low_eff_tr)}**."
        )
    if any(k in q for k in ["м-29", "m-29", "материал", "омбор"]):
        intent_lines.append(
            f"- **Материаллар (М-29)**: Жами сарф **{fmt_uzs(summary.get('total_materials', 0))}**, лимитдан ошган сўровлар: **{len(over_m29)} та**."
            if lang == "uz"
            else f"- **Materials (M-29)**: Total spend **{fmt_uzs(summary.get('total_materials', 0))}**, over-limit requests: **{len(over_m29)}**."
        )

    if lang == "uz":
        lines = [
            "### Python AI Молиявий Таҳлилчи (Реал вақт аудити)",
            "",
            "**1. Умумий молиявий кўрсаткичлар:**",
            f"- Жами харажат (Дебет): **{fmt_uzs(summary.get('total_spend', 0))}** | КС-2 (Кредит): **{fmt_uzs(summary.get('total_ks2', 0))}**",
            f"- Соф сальдо: **{fmt_uzs(summary.get('net_saldo', 0))}** | Фаол хавф суммаси: **{fmt_uzs(summary.get('active_risk_sum', 0))}**",
            f"- 1 м² медиана таннархи: **{fmt_uzs(med_m2)}** | Блокланган сохта табель: **{ghost_total} та**",
        ]
        if uso_line_uz:
            lines.append(uso_line_uz)
        if intent_lines:
            lines.extend(["", "**Сўров бўйича мақсадли таҳлил:**", *intent_lines])
        lines.extend(["", "**2. Аниқланган асосий молиявий хавфлар (Top аудит):**"])
        if findings:
            for i, f in enumerate(findings[:4], 1):
                lines.append(f"{i}. [{f['module']}] {f['uz']}")
        elif open_alerts:
            for i, a in enumerate(open_alerts[:3], 1):
                lines.append(f"{i}. [{a.get('module_origin')}] {a.get('title_uz')} — **{fmt_uzs(a.get('financial_risk_sum', 0))}**")
        else:
            lines.append("- Ҳозирча критик оғишлар аниқланмади.")

        if active_cost_rows:
            lines.extend(["", "**3. Объектлар таннархи ва 3-Way Match (Robust Z-Score):**"])
            for r in active_cost_rows[:5]:
                flag = " ⚠ OUTLIER" if abs(r["z"]) >= 2.0 else ""
                lines.append(
                    f"- **{r['name']}**: **{fmt_uzs(r['cost_m2'])}/м²** (Z={r['z']:+.2f}{flag}), 3-Way: **{r['match']}%**, сальдо: **{fmt_uzs(r['saldo'])}**"
                )

        lines.extend([
            "",
            "**4. Автоматик тавсиялар:**",
            "1. Юқоридаги тасдиқланмаган табел ва овқат/транспорт фарқларини ёпиш орқали жорий хавфни қисқартиринг.",
            "2. Z-score ≥ +2.0 бўлган объектларда М-29 ортиқча сарфини ПЭО тасдиғисиз блокланг.",
            "3. 3-Way Match 95% дан паст объектларда 1C:ERP USO24 юк хатлари ва КС-2 ёпилишини текширинг.",
        ])
        return "\n".join(lines)

    lines = [
        "### Python AI Financial Analyst (Real-Time Audit)",
        "",
        "**1. Financial Snapshot:**",
        f"- Total Spend (Debit): **{fmt_uzs(summary.get('total_spend', 0))}** | KS-2 (Credit): **{fmt_uzs(summary.get('total_ks2', 0))}**",
        f"- Net Saldo: **{fmt_uzs(summary.get('net_saldo', 0))}** | Active Risk Exposure: **{fmt_uzs(summary.get('active_risk_sum', 0))}**",
        f"- Median Cost/m²: **{fmt_uzs(med_m2)}** | Ghost Workers Blocked: **{ghost_total}**",
    ]
    if uso_line_en:
        lines.append(uso_line_en)
    if intent_lines:
        lines.extend(["", "**Targeted Analysis:**", *intent_lines])
    lines.extend(["", "**2. Top Detected Financial Risks:**"])
    for i, f in enumerate(findings[:4], 1):
        lines.append(f"{i}. [{f['module']}] {f['en']}")
    if active_cost_rows:
        lines.extend(["", "**3. Project Cost/m² & 3-Way Match (Robust Z-Score):**"])
        for r in active_cost_rows[:5]:
            flag = " ⚠ OUTLIER" if abs(r["z"]) >= 2.0 else ""
            lines.append(
                f"- **{r['name']}**: **{fmt_uzs(r['cost_m2'])}/m²** (Z={r['z']:+.2f}{flag}), 3-Way: **{r['match']}%**, saldo: **{fmt_uzs(r['saldo'])}**"
            )
    return "\n".join(lines)


def main() -> int:
    raw = sys.stdin.read()
    payload = json.loads(raw)
    db = payload["db"]
    summary = payload["summary"]
    question = payload.get("question", "")
    lang = payload.get("lang", "uz")

    uso_path = Path(__file__).resolve().parent.parent / "data" / "uso24_snapshot.json"
    uso24 = None
    if uso_path.exists():
        try:
            uso24 = json.loads(uso_path.read_text(encoding="utf-8"))
        except Exception:
            uso24 = None

    answer = analyze_erp(db, summary, uso24, question, lang)
    print(json.dumps({"ok": True, "engine": "python-ai-analyst", "answer": answer}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
