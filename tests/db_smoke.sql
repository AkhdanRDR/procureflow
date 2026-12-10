-- Run after schema.sql:  psql -v ON_ERROR_STOP=0 -f tests/db_smoke.sql   (each "EXPECTED ERROR" block must fail)
BEGIN;
INSERT INTO core.workspaces (id) VALUES ('11111111-1111-4111-8111-111111111111');
INSERT INTO core.suppliers (id, workspace_id, name) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','S1');
INSERT INTO core.products (id, workspace_id, sku, name, avg_price_90d) VALUES ('dddddddd-0001-4ddd-8ddd-dddddddddddd','11111111-1111-4111-8111-111111111111','RICE-5KG','Rice',60000);
INSERT INTO core.agent_runs (id, workspace_id, goal) VALUES ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','restock please');
INSERT INTO core.approval_gates (id, workspace_id, run_id, plans, selected_plan_id, draft_items, total, payload_hash)
VALUES ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','[]','balanced','[]',100,'sha256:'||repeat('a',64));
SAVEPOINT s1;
-- EXPECTED ERROR: GATE_NOT_APPROVED (PO for a pending gate)
INSERT INTO core.purchase_orders (workspace_id, run_id, gate_id, supplier_id, po_number, total, idempotency_key, committed_hash)
VALUES ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','PO-1',100,'k1','sha256:'||repeat('a',64));
ROLLBACK TO s1;
UPDATE core.approval_gates SET status='approved', approved_hash=payload_hash, approved_by='guest', approved_at=now(), approval_signature='sig' WHERE id='33333333-3333-4333-8333-333333333333';
SAVEPOINT s2;
-- EXPECTED ERROR: GATE_FROZEN (edit after approval)
UPDATE core.approval_gates SET total = 999 WHERE id='33333333-3333-4333-8333-333333333333';
ROLLBACK TO s2;
-- OK: approved gate + matching hash
INSERT INTO core.purchase_orders (workspace_id, run_id, gate_id, supplier_id, po_number, total, idempotency_key, committed_hash)
VALUES ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','PO-1',100,'k1','sha256:'||repeat('a',64));
SAVEPOINT s3;
-- EXPECTED ERROR: AUDIT_IMMUTABLE
INSERT INTO core.audit_logs (workspace_id, actor_type, actor_id, action) VALUES ('11111111-1111-4111-8111-111111111111','agent','x','t');
DELETE FROM core.audit_logs;
ROLLBACK TO s3;
SELECT core.reset_workspace_data('11111111-1111-4111-8111-111111111111');
SELECT count(*) AS suppliers_after_reset FROM core.suppliers;
ROLLBACK;
