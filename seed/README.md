# Demo seed (owner: Member 4)

`demo-seed.json` is loaded by Core whenever a workspace is created or reset. Target content (realistic Indonesian food-distributor data):
8 suppliers (one `is_new`, varied `reliability`), 25 products (sku `^[A-Z0-9-]{2,32}$`, `avg_price_90d`, `preferred_supplier`), 2–4 offers per product (price / moq / capacity / lead time),
inventory with 6–8 SKUs below demand, 12–15 open orders due within 7 days. The sample goal must yield a Balanced plan under Rp 50M.
Shape: `{ "suppliers": [...], "products": [...], "offers": [...], "inventory": [...], "orders": [{ "order_no": "...", "lines": [...] }] }` (finalise with Member 2 on Day 2).
