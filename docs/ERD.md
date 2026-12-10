# Entity-relationship diagram (schema `core`)

Source of truth is [`/schema.sql`](../schema.sql). Every table also carries `workspace_id`; child tables reference parents through **composite foreign keys** `(workspace_id, id)`, so cross-workspace references are impossible at the database level.

```mermaid
erDiagram
  workspaces ||--o{ suppliers : owns
  workspaces ||--o{ products : owns
  workspaces ||--o{ orders : owns
  workspaces ||--o{ agent_runs : owns
  suppliers ||--o{ supplier_offers : lists
  products  ||--o{ supplier_offers : "offered as"
  products  ||--|| inventory : "stock of"
  suppliers |o--o{ products : "preferred for"
  orders    ||--o{ order_lines : contains
  products  ||--o{ order_lines : "demand for"
  agent_runs ||--o{ run_events : emits
  agent_runs ||--o{ quote_batches : requests
  quote_batches ||--o{ quotes : collects
  suppliers ||--o{ quotes : answers
  agent_runs ||--o{ approval_gates : "pauses at"
  approval_gates |o--o| approval_gates : "replan parent"
  approval_gates ||--o{ purchase_orders : "authorises"
  suppliers ||--o{ purchase_orders : receives
  purchase_orders ||--o{ po_items : contains
  products ||--o{ po_items : "bought as"
  workspaces ||--o{ audit_logs : "append-only trail"

  workspaces { uuid id PK
    timestamptz expires_at
    timestamptz seeded_at
    int daily_run_quota }
  suppliers { uuid id PK
    uuid workspace_id FK
    text name
    numeric reliability
    bool is_new
    bigint min_order_value }
  products { uuid id PK
    uuid workspace_id FK
    text sku
    bigint avg_price_90d
    uuid preferred_supplier_id FK }
  supplier_offers { uuid id PK
    uuid supplier_id FK
    uuid product_id FK
    bigint unit_price
    int moq
    int capacity
    int lead_time_days }
  agent_runs { uuid id PK
    uuid workspace_id FK
    text goal
    jsonb parsed_spec
    text status
    int replan_count
    int last_seq }
  run_events { uuid run_id PK
    int seq PK
    text type
    jsonb data }
  approval_gates { uuid id PK
    uuid run_id FK
    uuid parent_gate_id FK
    int sequence_no
    int revision
    text status
    jsonb draft_items
    text payload_hash
    text approved_hash
    text approval_signature
    text approved_by }
  purchase_orders { uuid id PK
    uuid gate_id FK
    uuid supplier_id FK
    text po_number
    bigint total
    text status
    text idempotency_key
    text committed_hash }
  po_items { uuid id PK
    uuid po_id FK
    text sku
    int quantity
    bigint unit_price
    bigint line_total }
  audit_logs { bigint id PK
    uuid workspace_id FK
    text actor_type
    text action
    text payload_hash
    jsonb details }
```

## Other schemas
* `agent`: `llm_cache`, `eval_runs`, plus LangGraph's `checkpoints`, `checkpoint_writes`, `checkpoint_blobs`, `checkpoint_migrations` (created by `PostgresSaver.setup()`).
* `simulator`: `supplier_profiles` (chaos knobs), `rfq_batches`, `rfq_quotes`, `po_receipts`, `webhook_deliveries`. No foreign keys into `core`.

## Database-level guarantees (tested by `tests/db_smoke.sql`)
| Guarantee | Mechanism |
|---|---|
| A purchase order cannot exist without an approved gate whose hash matches | trigger `trg_po_requires_approval` |
| An approved/committed gate cannot be edited | trigger `trg_gates_freeze` |
| Audit log is append-only | trigger `trg_audit_immutable` (purge only inside `reset_workspace_data` / `purge_expired_workspaces`) |
| One active run per workspace, one pending gate per run | partial unique indexes |
| Judges never see each other's data / 1-click reset | `workspace_id` + composite FKs; `core.reset_workspace_data(uuid)` |
