import json
from pathlib import Path

SEED = Path(__file__).resolve().parents[2] / "seed" / "demo_seed.json"


def test_seed_counts_and_budget():
    seed = json.loads(SEED.read_text(encoding="utf-8"))

    assert len(seed["suppliers"]) == 8
    assert len(seed["skus"]) == 25
    assert len(seed["open_orders"]) == 12

    sku_ids = {s["id"] for s in seed["skus"]}
    sup_ids = {s["id"] for s in seed["suppliers"]}
    assert all(
        o["sku_id"] in sku_ids and o["supplier_id"] in sup_ids for o in seed["offers"]
    )

    goal = seed["sample_goal"]
    total = 0
    for item in goal["required_items"]:
        prices = [
            o["unit_price_idr"]
            for o in seed["offers"]
            if o["sku_id"] == item["sku_id"] and o["stock"] >= item["qty"]
        ]
        total += item["qty"] * min(prices)

    assert total == goal["cheapest_total_idr"]
    assert total < goal["budget_idr"]

