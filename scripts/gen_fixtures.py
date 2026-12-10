"""Generates contracts/hash-test-vectors.json and contracts/fixtures/golden-run.events.jsonl.
Reference canonicalisation: sorted keys, no whitespace, UTF-8, integers only (DESIGN.md section 10)."""
import json, hashlib, uuid, datetime, pathlib, random

ROOT = pathlib.Path(__file__).resolve().parent.parent
WS = "11111111-1111-4111-8111-111111111111"
RUN = "22222222-2222-4222-8222-222222222222"
G1 = "33333333-3333-4333-8333-333333333333"
G2 = "44444444-4444-4444-8444-444444444444"
A, B, C = ("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "cccccccc-cccc-4ccc-8ccc-cccccccccccc")
NAMES = {A: "CV Sumber Pangan", B: "PT Nusantara Grosir", C: "UD Berkah Tani"}
PID = {"RICE-5KG": "dddddddd-0001-4ddd-8ddd-dddddddddddd", "OIL-2L": "dddddddd-0002-4ddd-8ddd-dddddddddddd", "SUGAR-1KG": "dddddddd-0003-4ddd-8ddd-dddddddddddd"}

def canon(o): return json.dumps(o, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
def phash(o): return "sha256:" + hashlib.sha256(canon(o).encode("utf-8")).hexdigest()
def it(s, sku, q, p, lt): return {"supplier_id": s, "sku": sku, "quantity": q, "unit_price": p, "lead_time_days": lt}
def payload(gate, items):
    items = sorted(items, key=lambda i: (i["supplier_id"], i["sku"]))
    return {"v": 1, "workspace_id": WS, "run_id": RUN, "gate_id": gate, "currency": "IDR", "items": items,
            "total": sum(i["quantity"] * i["unit_price"] for i in items)}

items1 = [it(A, "RICE-5KG", 300, 62000, 2), it(A, "OIL-2L", 120, 34500, 2), it(B, "RICE-5KG", 100, 63500, 1), it(C, "SUGAR-1KG", 200, 14800, 3)]
items2 = [it(A, "RICE-5KG", 300, 62000, 2), it(A, "OIL-2L", 120, 34500, 2), it(B, "RICE-5KG", 100, 63500, 1), it(B, "SUGAR-1KG", 200, 15500, 2)]
items1_edit = [dict(i) for i in items1]; items1_edit[0]["quantity"] = 310
p1, p2, p1e = payload(G1, items1), payload(G2, items2), payload(G1, items1_edit)

shuffled = {k: p1[k] for k in random.Random(7).sample(list(p1), len(p1))}
shuffled["items"] = [{k: i[k] for k in random.Random(3).sample(list(i), len(i))} for i in reversed(p1["items"])]
vectors = {
  "spec": "DESIGN.md section 10. Hash = 'sha256:' + hex(SHA-256(UTF-8(canonical JSON))). Canonical JSON = keys sorted ascending (ordinal), no whitespace, integers only, items sorted by (supplier_id, sku) ordinal.",
  "vectors": [
    {"name": "gate1_balanced_plan", "input_json_text": json.dumps(p1), "canonical": canon(p1), "expected_hash": phash(p1)},
    {"name": "gate1_same_content_shuffled_key_and_item_order", "input_json_text": json.dumps(shuffled), "canonical": canon(p1), "expected_hash": phash(p1)},
    {"name": "gate1_after_human_edit_quantity_300_to_310", "input_json_text": json.dumps(p1e), "canonical": canon(p1e), "expected_hash": phash(p1e), "note": "differs from gate1: an edit MUST change the hash and invalidate any approval"},
    {"name": "gate2_after_replan", "input_json_text": json.dumps(p2), "canonical": canon(p2), "expected_hash": phash(p2)},
  ],
}
assert vectors["vectors"][0]["expected_hash"] != vectors["vectors"][2]["expected_hash"]
(ROOT / "contracts/hash-test-vectors.json").write_text(json.dumps(vectors, indent=2, ensure_ascii=False) + "\n")

# ---- golden run fixture: {"delay_ms": n, "event": {...}} per line -------------------------------------------------
t = datetime.datetime(2026, 12, 12, 9, 0, 0, tzinfo=datetime.timezone.utc)
seq = 0; lines = []
def ev(type_, data, step=None, delay=300):
    global seq, t
    seq += 1; t += datetime.timedelta(milliseconds=delay)
    e = {"event_id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{RUN}/{seq}")), "seq": seq, "type": type_, "run_id": RUN, "workspace_id": WS,
         "ts": t.isoformat(timespec="milliseconds").replace("+00:00", "Z"), "step_id": step, "data": data}
    lines.append({"delay_ms": delay, "event": e})
def cid(n): return str(uuid.uuid5(uuid.NAMESPACE_URL, f"call/{n}"))
def tool(step, name, args, summary, ms, preview=None, wait=400):
    c = cid(f"{step}/{name}/{seq}")
    ev("tool_called", {"call_id": c, "tool": name, "arguments": args}, step, 150)
    ev("tool_result", {"call_id": c, "tool": name, "ok": True, "duration_ms": ms, "summary": summary, "preview": preview, "error": None}, step, wait)
def step(sid, label, kind, fn, rationale, dur):
    ev("step_started", {"label": label, "kind": kind}, sid, 200); fn()
    ev("step_finished", {"status": "ok", "duration_ms": dur, "rationale": rationale}, sid, 200)
def full(items):
    return [dict(i, product_id=PID[i["sku"]], supplier_name=NAMES[i["supplier_id"]], line_total=i["quantity"] * i["unit_price"]) for i in sorted(items, key=lambda i: (i["supplier_id"], i["sku"]))]
GRAPH = {"nodes": [
  {"id": "parse_goal", "label": "Understand goal", "kind": "llm", "tool": None},
  {"id": "load_context", "label": "Load orders & stock", "kind": "tool", "tool": "compute_shortfalls"},
  {"id": "request_quotes", "label": "Request supplier quotes", "kind": "tool", "tool": "request_quotes"},
  {"id": "await_quotes", "label": "Wait for quotes (webhooks)", "kind": "wait", "tool": "get_quotes"},
  {"id": "optimize", "label": "Optimise basket", "kind": "tool", "tool": "optimize"},
  {"id": "policy_check", "label": "Policy checks", "kind": "tool", "tool": "policy_check"},
  {"id": "approval_gate", "label": "Human approval", "kind": "gate", "tool": None},
  {"id": "commit_pos", "label": "Commit purchase orders", "kind": "tool", "tool": "commit_purchase_orders"},
  {"id": "send_pos", "label": "Send to suppliers", "kind": "tool", "tool": "send_purchase_orders"},
  {"id": "summarize", "label": "Summarise", "kind": "llm", "tool": None}],
  "edges": []}
ids = [n["id"] for n in GRAPH["nodes"]]; GRAPH["edges"] = [{"from": a, "to": b} for a, b in zip(ids, ids[1:])]

def plans(sel_items, sel_total, lt):
    base = 35_200_000
    return [{"plan_id": "cheapest", "total_cost": 31_400_000, "lead_time_days": 3, "supplier_count": 2, "savings_vs_baseline": base - 31_400_000, "uncovered_qty": 0, "duplicate_of": None},
            {"plan_id": "fastest", "total_cost": 34_900_000, "lead_time_days": 1, "supplier_count": 3, "savings_vs_baseline": base - 34_900_000, "uncovered_qty": 0, "duplicate_of": None},
            {"plan_id": "balanced", "total_cost": sel_total, "lead_time_days": lt, "supplier_count": 3, "savings_vs_baseline": base - sel_total, "uncovered_qty": 0, "duplicate_of": None}]

ev("run_started", {"goal": "Restock for next week's orders, budget Rp 50M, prefer suppliers with under 3-day lead time",
    "parsed_spec": {"budget": 50_000_000, "max_lead_time_days": 3, "max_suppliers": 3, "preferences": ["fast delivery"]}, "plan_graph": GRAPH}, None, 200)
step("parse_goal", "Understand goal", "llm", lambda: None, "Budget Rp 50M, lead time at most 3 days, up to 3 suppliers.", 820)
step("load_context", "Load orders & stock", "tool", lambda: (
    tool("load_context", "get_open_orders", {"due_within_days": 7}, "12 open orders, 3 SKUs needed", 41),
    tool("load_context", "compute_shortfalls", {}, "Shortfall: RICE-5KG 400, OIL-2L 120, SUGAR-1KG 200", 33,
         {"shortfalls": [{"sku": "RICE-5KG", "quantity": 400}, {"sku": "OIL-2L", "quantity": 120}, {"sku": "SUGAR-1KG", "quantity": 200}]})),
    "Demand exceeds on-hand plus inbound for 3 SKUs.", 120)
step("request_quotes", "Request supplier quotes", "tool", lambda: tool("request_quotes", "request_quotes", {"skus": ["RICE-5KG", "OIL-2L", "SUGAR-1KG"]}, "RFQ sent to 3 suppliers (batch pending)", 58), "Asked all active suppliers; replies arrive by webhook.", 90)
step("await_quotes", "Wait for quotes (webhooks)", "wait", lambda: (
    tool("await_quotes", "get_quotes", {"poll": 1}, "1/3 suppliers replied", 12, wait=900),
    tool("await_quotes", "get_quotes", {"poll": 2}, "3/3 suppliers replied (1 partial stock)", 14, wait=1200)), "All suppliers responded within the 20 s window.", 2400)
step("optimize", "Optimise basket", "tool", lambda: tool("optimize", "optimize", {"batch_id": cid("batch")}, "3 plans: cheapest / fastest / balanced (OPTIMAL, 184 ms)", 190), "Balanced plan keeps lead time at 3 days while saving vs the status quo.", 260)
step("policy_check", "Policy checks", "tool", lambda: tool("policy_check", "policy_check", {}, "1 warning: NEW_SUPPLIER", 9), "One supplier has no purchase history.", 30)
flags1 = [{"code": "NEW_SUPPLIER", "severity": "warn", "message": "UD Berkah Tani has no purchase history.", "evidence": {"supplier_id": C}}]
ev("step_started", {"label": "Human approval", "kind": "gate"}, "approval_gate", 200)
ev("approval_required", {"gate_id": G1, "sequence_no": 1, "revision": 1, "payload_hash": phash(p1), "selected_plan_id": "balanced", "plans": plans(items1, p1["total"], 3),
    "items": full(items1), "total": p1["total"], "flags": flags1, "budget": 50_000_000}, "approval_gate", 300)
ev("rejected", {"gate_id": G1, "comment": "No supplier slower than 2 days please", "rejected_at": lines[-1]["event"]["ts"], "replan_count": 1}, "approval_gate", 9000)
ev("replanned", {"previous_gate_id": G1, "reason": "Human asked for max lead time of 2 days",
    "constraint_deltas": {"max_lead_time_days": {"from": 3, "to": 2}}, "reset_nodes": ["optimize", "policy_check", "approval_gate"]}, None, 600)
step("optimize", "Optimise basket", "tool", lambda: tool("optimize", "optimize", {"batch_id": cid("batch"), "constraints": {"max_lead_time_days": 2}}, "3 plans under new lead-time limit (OPTIMAL, 171 ms)", 175), "Sugar moves to a 2-day supplier at +Rp 140k.", 230)
step("policy_check", "Policy checks", "tool", lambda: tool("policy_check", "policy_check", {}, "No flags", 8), "All suppliers have history.", 25)
ev("step_started", {"label": "Human approval", "kind": "gate"}, "approval_gate", 200)
ev("approval_required", {"gate_id": G2, "sequence_no": 2, "revision": 1, "payload_hash": phash(p2), "selected_plan_id": "balanced", "plans": plans(items2, p2["total"], 2),
    "items": full(items2), "total": p2["total"], "flags": [], "budget": 50_000_000}, "approval_gate", 300)
ev("approved", {"gate_id": G2, "payload_hash": phash(p2), "approved_by": "guest-7f3a", "approved_at": lines[-1]["event"]["ts"]}, "approval_gate", 7000)
ev("step_finished", {"status": "ok", "duration_ms": 7300, "rationale": "Approved by human; hash verified."}, "approval_gate", 100)
step("commit_pos", "Commit purchase orders", "tool", lambda: tool("commit_pos", "commit_purchase_orders", {"gate_id": G2, "payload_hash": phash(p2)}, "2 purchase orders created, hash verified", 64), "Core re-verified the approved hash before writing.", 90)
POS = [{"po_id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"po/{s}")), "po_number": f"PO-2026-{n:04d}", "supplier_id": s, "supplier_name": NAMES[s],
        "total": sum(i["quantity"] * i["unit_price"] for i in items2 if i["supplier_id"] == s), "status": "committed"} for n, s in ((1, A), (2, B))]
ev("committed", {"gate_id": G2, "payload_hash": phash(p2), "purchase_orders": POS}, "commit_pos", 150)
step("send_pos", "Send to suppliers", "tool", lambda: tool("send_pos", "send_purchase_orders", {"gate_id": G2}, "2 POs sent, 2 acknowledged", 1300), "Both suppliers acknowledged by webhook.", 1400)
ev("step_started", {"label": "Summarise", "kind": "llm"}, "summarize", 200)
ev("step_finished", {"status": "ok", "duration_ms": 900, "rationale": "Wrote the closing report."}, "summarize", 900)
ev("run_completed", {"duration_ms": 31000, "summary": {"total_spend": p2["total"], "po_count": 2, "savings_vs_baseline": 35_200_000 - p2["total"],
    "narrative": "Two purchase orders placed, Rp 3.0M under the status-quo basket, all deliveries within 2 days."}}, None, 200)
with open(ROOT / "contracts/fixtures/golden-run.events.jsonl", "w") as f:
    for l in lines: f.write(json.dumps(l, ensure_ascii=False) + "\n")
print("events:", len(lines), "gate1", phash(p1)[:23], "gate2", phash(p2)[:23])
