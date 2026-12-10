# ProcureFlow — Design Specification

> **Agentic procurement desk for MSMEs, delivered as a single web application.**
> A human states a goal; an AI agent plans, calls tools, optimises a purchase basket and **pauses at an
> approval gate**. Nothing is bought until a human approves *exactly what they saw*, and the backend
> enforces that cryptographically.

Status: contract v0.1 (frozen at milestone M0). Machine-readable contracts live in [`/contracts`](contracts/); this document is the human-readable source of intent.

---

## 1. Goals and non-negotiables

| # | Requirement | How it is met |
|---|---|---|
| 1 | Beyond text generation | The agent runs a LangGraph state machine whose tools query and mutate a real database (quotes, optimiser run, purchase orders, webhooks). |
| 2 | Tool calling and action execution | 12 typed tool endpoints in Core (section 7); every call is logged to `core.audit_logs` and streamed to the UI. |
| 3 | Reasoning and task decomposition | Goal -> structured spec -> 10-node plan graph, with a **replan** path driven by human feedback. |
| 4 | Human-in-the-loop | Approval gate bound to a SHA-256 payload hash, plus HMAC approval signature, DB triggers and idempotent commit (section 10). |
| 5 | Single platform | Browser web app only. Backend services are implementation details behind one deployed link. |
| 6 | Independent judge testing | Each browser session gets its own seeded **workspace** (isolated by `workspace_id`); 1-click reset. |

**The LLM never touches money.** It parses goals, chooses tools, explains plans and interprets human feedback.
Prices, quantities, totals, hashes, flags and the commit itself are computed by deterministic code.

---

## 2. Components and ownership

| Service | Tech | Owner | Port | DB schema | Responsibility |
|---|---|---|---|---|---|
| `frontend` | Next.js (App Router), React Flow, SignalR client | M1 | 3000 | – | Mission Control UI, plan graph, tool log, Approval Card |
| `core-api` | ASP.NET Core (C#), EF Core, OR-Tools, SignalR | M2 | 8080 | `core` | Domain API, approval/policy gate, optimiser, real-time hub, audit log |
| `supplier-sim` | ASP.NET Core (C#) | M2 | 8081 | `simulator` | Fake external suppliers: async quotes, PO acknowledgements, signed webhooks, chaos knobs |
| `agent-service` | FastAPI, LangGraph | M3 + M4 | 8000 | `agent` | The agent graph, LLM calls, checkpointing, LLM cache, fallbacks |
| `postgres` | PostgreSQL 16 | M2 | 5432 | all | One server, three isolated schemas, one role per service |
| `redis` | Redis 7 | M2 | 6379 | – | Rate limiting counters, distributed run lock |

Rules: **services talk only over HTTP** (no cross-schema FKs). **The agent never reads the domain DB**; it only calls Core's tool endpoints. Core is the single authority for state.

---

## 3. End-to-end sequence

```mermaid
sequenceDiagram
  autonumber
  actor H as Human (Browser / Next.js)
  participant C as Core API (ASP.NET Core)
  participant A as Agent Service (FastAPI + LangGraph)
  participant S as Supplier Simulator
  participant DB as Postgres

  H->>C: POST /api/workspaces (guest session)
  C->>DB: INSERT workspace + seed demo data
  C-->>H: 201 {workspace_id, token}
  H->>C: WebSocket /hubs/events (JWT) + JoinRun
  H->>C: POST /api/runs {goal}
  C->>DB: INSERT core.agent_runs (queued)
  C->>A: POST /runs {run_id, workspace_id, goal}
  C-->>H: 202 {run_id}

  A->>C: POST /internal/events (run_started, plan_graph)
  C-->>H: SignalR event run_started
  loop each node: parse_goal, load_context, ...
    A->>C: POST /internal/events (step_started, tool_called)
    A->>C: POST /internal/tools/{tool}
    C->>DB: workspace-scoped query / mutation
    C-->>A: 200 result
    A->>C: POST /internal/events (tool_result, step_finished)
    C-->>H: SignalR events
  end

  A->>C: POST /internal/tools/request-quotes
  C->>S: POST /rfq {callback_url}
  C-->>A: 202 {batch_id}
  S-->>C: webhook /webhooks/simulator/quotes (HMAC, per supplier, async)
  A->>C: GET /internal/tools/quotes/{batch} (poll 1 s, max 20 s)
  A->>C: POST /internal/tools/optimize
  C->>C: OR-Tools: cheapest | fastest | balanced
  C-->>A: 3 plans
  A->>C: POST /internal/tools/policy-check
  A->>C: POST /internal/tools/gates
  C->>DB: INSERT approval_gates (pending, payload_hash)
  C-->>H: approval_required (plans, items, flags, hash)
  Note over A: LangGraph interrupt(): state checkpointed in Postgres, graph is paused

  opt human edits the draft
    H->>C: PUT /api/gates/{id}/draft  (or POST select-plan)
    C->>DB: re-price, new draft_items, NEW payload_hash, revision+1, approval cleared
    C-->>H: gate_edited
  end

  alt Approve
    H->>C: POST /api/gates/{id}/approve {revision, payload_hash, acknowledged_flags}
    C->>DB: verify hash + revision, status=approved, approved_hash, HMAC signature
    C-->>H: approved
    C->>A: POST /runs/{id}/resume {decision: approved}
    A->>C: POST /internal/tools/purchase-orders/commit {gate_id, payload_hash, idempotency_key}
    C->>DB: re-verify status, hash, signature, recompute hash from stored draft, INSERT POs (trigger re-checks)
    C-->>A: 200 | 409 HASH_MISMATCH / GATE_NOT_APPROVED
    C-->>H: committed
    A->>C: POST /internal/tools/purchase-orders/send
    C->>S: POST /purchase-orders
    S-->>C: webhook /webhooks/simulator/po-ack
    A->>C: POST /internal/events (run_completed)
    C-->>H: run_completed
  else Reject with comment (replan loop, max 3)
    H->>C: POST /api/gates/{id}/reject {comment}
    C->>DB: gate.status = rejected, run.replan_count+1
    C-->>H: rejected
    C->>A: POST /runs/{id}/resume {decision: rejected, comment}
    A->>A: LLM turns comment into constraint deltas (validated)
    A->>C: POST /internal/events (replanned, reset_nodes)
    C-->>H: replanned (graph nodes reset to idle)
    A->>C: optimize (new constraints) then POST /internal/tools/gates (parent_gate_id = rejected gate)
    C-->>H: approval_required (sequence_no + 1)
  end
```

### Plan graph (LangGraph nodes = `step_id`s)

`parse_goal` (llm) -> `load_context` -> `request_quotes` -> `await_quotes` (wait) -> `optimize` -> `policy_check` -> **`approval_gate`** (interrupt) -> `commit_pos` -> `send_pos` -> `summarize` (llm).
Replan edge: `approval_gate` --(rejected)--> `replan` (llm, constraint deltas) -> `optimize`.

### State machines

```
run:   queued -> running -> awaiting_approval -> committing -> completed
                    ^              |   (reject, replan_count < 3)
                    +--------------+
       any non-terminal -> failed | cancelled          (3rd rejection -> cancelled, code MAX_REPLANS_REACHED)
gate:  pending -> approved -> committed
       pending -> rejected | superseded (replaced by a replan) | expired (1 h)
```
At most **one active run per workspace** (partial unique index) and **one pending gate per run**.

---

## 4. Security and service-to-service authentication

| Hop | Mechanism |
|---|---|
| Browser -> Core | `Authorization: Bearer <JWT>` (HS256, 8 h, claims `ws` = workspace_id, `sub` = `guest-xxxx`). Minted by `POST /api/workspaces`. Every query is filtered by `ws` (EF Core global query filter). |
| Browser -> SignalR | `wss://<api>/hubs/events?access_token=<JWT>` (browsers cannot set headers on WebSockets). |
| Core <-> Agent, Core -> Simulator | `X-Service-Token: <SERVICE_TOKEN>` (constant-time compare). Agent -> Core also sends `X-Workspace-Id`; Core re-checks the run belongs to that workspace. |
| Simulator -> Core (webhooks) | `X-Sim-Timestamp`, `X-Sim-Delivery-Id`, `X-Sim-Signature: sha256=hex(HMAC_SHA256(SIM_WEBHOOK_SECRET, timestamp + "." + rawBody))`. Reject skew > 5 min; dedupe on delivery id. |
| Database | One role per service (`core_svc`, `agent_svc`, `sim_svc`) with `search_path` pinned to its own schema. |
| Abuse limits | `POST /api/workspaces` 5/min/IP; `POST /api/runs` 5/min/workspace, 30/day/workspace; goal 5–500 chars; one active run per workspace. |

---

## 5. REST contract — browser endpoints

Authoritative schemas: [`contracts/core.openapi.yaml`](contracts/core.openapi.yaml). Money is **integer IDR**. IDs are UUIDs. Times are ISO-8601 UTC.

**Error envelope (all services)**
```json
{ "error": { "code": "HASH_MISMATCH", "message": "Human-readable text", "details": {}, "request_id": "01J..." } }
```
Status codes: `400` malformed, `401` auth, `404` not in this workspace, `409` state conflict, `422` validation, `429` rate limit, `502/503/504` upstream.

| Method + path | Purpose | Success | Errors |
|---|---|---|---|
| `POST /api/workspaces` | Create seeded guest workspace | `201 {workspace_id, token, expires_at, sample_goals[]}` | `429` |
| `POST /api/workspaces/reset` | Wipe + re-seed (cancels active run) | `200 {reset_at}` | `401` |
| `GET /api/overview` | Dashboard counts + current shortfalls | `200` | `401` |
| `GET /api/suppliers` `/products` `/orders` `/purchase-orders[/{id}]` | Read models for the data tabs | `200 {items[]}` | `401`, `404` |
| `POST /api/runs` | Start agent run | `202 {run_id, status:"queued"}` | `409 RUN_ALREADY_ACTIVE`, `422`, `429`, `503` |
| `GET /api/runs` `GET /api/runs/{id}` | List / read runs | `200` | `404` |
| `GET /api/runs/{id}/events?after_seq=N` | Catch-up after reconnect | `200 {items[], last_seq}` | `404` |
| `POST /api/runs/{id}/cancel` | Cancel | `200` | `409` |
| `GET /api/gates/{id}` | Current gate state | `200 Gate` | `404` |
| `POST /api/gates/{id}/select-plan` | Switch cheapest/fastest/balanced | `200 Gate` (new hash) | `409 REVISION_STALE` |
| `PUT /api/gates/{id}/draft` | Edit quantities / swap supplier | `200 Gate` (new hash) | `409`, `422 MOQ_VIOLATION / CAPACITY_EXCEEDED` |
| `POST /api/gates/{id}/approve` | Approve | `200 {status:"approved", payload_hash, approved_at, approval_signature}` | `409 HASH_MISMATCH / REVISION_STALE / GATE_NOT_PENDING`, `422 FLAGS_NOT_ACKNOWLEDGED` |
| `POST /api/gates/{id}/reject` | Reject with comment | `200 {status:"rejected", will_replan, replan_count}` | `409` |

**Start a run**
```http
POST /api/runs
Authorization: Bearer eyJ...
{ "goal": "Restock for next week's orders, budget Rp 50M, prefer suppliers with under 3-day lead time" }

202 { "run_id": "22222222-2222-4222-8222-222222222222", "status": "queued" }
```

**Edit the draft** (client sends only supplier, SKU, quantity; **prices are never trusted from the client**, Core re-prices from the quote)
```http
PUT /api/gates/33333333-3333-4333-8333-333333333333/draft
{ "revision": 1, "items": [ { "supplier_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "sku": "RICE-5KG", "quantity": 310 } ] }
```
Items not listed keep their current values. Response: the full gate, with `revision: 2` and a **new `payload_hash`**. Validation: quantity must respect MOQ and supplier capacity (`422`); exceeding budget is allowed but raises an `OVER_BUDGET` flag (severity `high`).

**Approve**
```http
POST /api/gates/33333333-3333-4333-8333-333333333333/approve
{ "revision": 2, "payload_hash": "sha256:<the hash the UI is displaying>", "acknowledged_flags": ["OVER_BUDGET"] }

200 { "gate_id": "3333...", "status": "approved", "payload_hash": "sha256:...", "approved_by": "guest-7f3a",
      "approved_at": "2026-12-12T09:00:21.400Z", "approval_signature": "9c1e..." }
409 { "error": { "code": "HASH_MISMATCH", "message": "The plan changed since you reviewed it...", "details": { "current_hash": "sha256:..." } } }
```
Every flag with severity `high` must appear in `acknowledged_flags`, otherwise `422 FLAGS_NOT_ACKNOWLEDGED`.

**Reject (drives replan)**
```http
POST /api/gates/33333333-3333-4333-8333-333333333333/reject
{ "comment": "No supplier slower than 2 days please" }
200 { "status": "rejected", "will_replan": true, "replan_count": 1 }
```

---

## 6. Real-time channel (SignalR)

* Hub URL: `/hubs/events`. Client calls `JoinRun(runId)` (server verifies the run belongs to the JWT's workspace) and receives `event` messages. `LeaveRun(runId)` to stop.
* Reconnect: `withAutomaticReconnect()`; after reconnect call `GET /api/runs/{id}/events?after_seq=<last seen>`. A gap in `seq` triggers the same catch-up.
* Transports: WebSockets with long-polling fallback (SSE disabled).

---

## 7. Internal contract — agent tool endpoints

Auth on every call: `X-Service-Token`, `X-Workspace-Id`. Base: `http://core-api:8080`. Schemas: `core.openapi.yaml` (tag `internal`).
Every tool call writes an `audit_logs` row (`actor_type=agent`). Mutating tools require an `idempotency_key` (24 h dedupe window).

| Tool (`POST` unless noted) | Request (key fields) | Response (key fields) | Status |
|---|---|---|---|
| `/internal/events` | `{run_id, type, step_id, data}` | `{seq}` | 202 |
| `/internal/tools/get-open-orders` | `{due_within_days}` | `{orders[]}` | 200 |
| `/internal/tools/get-inventory` | `{skus[]}` | `{items[]}` | 200 |
| `/internal/tools/compute-shortfalls` | `{due_within_days}` | `{shortfalls:[{sku, demand, on_hand, inbound, safety_stock, quantity}]}` | 200 |
| `/internal/tools/get-supplier-catalog` | `{skus[]}` | `{offers[]}` | 200 |
| `/internal/tools/request-quotes` | `{run_id, skus[], supplier_ids?[]}` | `{batch_id, expected, status:"pending"}` | 202, 502 |
| `GET /internal/tools/quotes/{batchId}` | – | `{status, expected, received, quotes[]}` | 200, 404 |
| `/internal/tools/optimize` | `{batch_id, constraints}` (tests: + `shortfalls`, `offers`) | `{solver, solve_ms, baseline, plans[3]}` | 200, 422, 504 |
| `/internal/tools/policy-check` | `{items[], budget}` | `{flags[]}` | 200 |
| `/internal/tools/gates` | `{run_id, parent_gate_id?, plans[], selected_plan_id, budget}` | `Gate` (status `pending`) | 201, 409 |
| `GET /internal/tools/gates/{id}` | – | `Gate` | 200 |
| `/internal/tools/purchase-orders/commit` | `{gate_id, payload_hash, idempotency_key}` | `{already_committed, payload_hash, purchase_orders[]}` | 200, 409 |
| `/internal/tools/purchase-orders/send` | `{gate_id, idempotency_key}` | `{sent[]}` | 202, 409, 502 |

**Commit** deliberately accepts **no items**: Core commits only what is stored in the gate it approved.

```http
POST /internal/tools/purchase-orders/commit
X-Service-Token: ...   X-Workspace-Id: 1111...
{ "gate_id": "44444444-4444-4444-8444-444444444444", "payload_hash": "sha256:f13b...", "idempotency_key": "run-2222/commit/1" }

200 { "already_committed": false, "payload_hash": "sha256:f13b...", "purchase_orders": [ { "id": "...", "po_number": "PO-2026-0001", "supplier_id": "aaaa...", "total": 22740000, "status": "committed" } ] }
409 { "error": { "code": "GATE_NOT_APPROVED" | "HASH_MISMATCH" | "ALREADY_COMMITTED", "message": "...", "details": {} } }
```

### Calls Core makes to the Supplier Simulator (contract: `sim.openapi.yaml`)

* `POST http://supplier-sim:8081/rfq` `{batch_id, workspace_id, callback_url, items[]}` -> `202`. The simulator later POSTs **one webhook per supplier** to `callback_url` (`QuoteWebhook`).
* `POST http://supplier-sim:8081/purchase-orders` `{po_id, ..., callback_url, items[], total}` -> `202`; acknowledgement arrives at `/webhooks/simulator/po-ack`.

### Calls Core makes to the Agent (contract: `agent.openapi.yaml`)

`POST /runs {run_id, workspace_id, goal}` -> `202`; `POST /runs/{id}/resume {gate_id, decision, comment?, payload_hash?, idempotency_key}` -> `202`.

### Policy flags (computed by Core, never by the LLM)

| Code | Severity | Rule |
|---|---|---|
| `PRICE_ANOMALY` | warn (>15%) / high (>30%) | `unit_price > 1.15 x products.avg_price_90d` |
| `NEW_SUPPLIER` | warn | `suppliers.is_new` |
| `NEAR_BUDGET` | info | total >= 95% of budget |
| `OVER_BUDGET` | **high** | total > budget (only reachable through human edits) |
| `SINGLE_SOURCE` | info | one supplier receives > 70% of spend |
| `LATE_DELIVERY` | warn | any `lead_time_days` > order due date window |
| `UNCOVERED_DEMAND` | **high** | plan leaves shortfall quantity unbought |
| `MOQ_VIOLATION`, `CAPACITY_EXCEEDED` | **high** | produced only by edit validation |

---

## 8. Webhooks (Simulator -> Core)

| Endpoint | Payload | Core behaviour |
|---|---|---|
| `POST /webhooks/simulator/quotes` | `{batch_id, workspace_id, supplier_id, quotes:[{sku, status, unit_price, moq, available_qty, lead_time_days, valid_until}]}` | Verify signature, dedupe on `X-Sim-Delivery-Id`, upsert `core.quotes`, bump `quote_batches.received` (status `partial` -> `complete`), audit. `204`; `401` on bad signature. |
| `POST /webhooks/simulator/po-ack` | `{po_id, workspace_id, status: acknowledged\|rejected, supplier_ref_number}` | Update PO status + timestamps, emit `tool_result` update, `204`. |

---

## 9. Real-time event schema

Authoritative JSON Schema: [`contracts/events.schema.json`](contracts/events.schema.json). A replayable recording of a full run (including a reject -> replan loop) is in [`contracts/fixtures/golden-run.events.jsonl`](contracts/fixtures/golden-run.events.jsonl); the frontend's mock transport plays it back.

**Envelope (every event)**
```json
{
  "event_id": "uuid", "seq": 17, "type": "tool_result",
  "run_id": "uuid", "workspace_id": "uuid", "ts": "2026-12-12T09:00:06.412Z",
  "step_id": "optimize",
  "data": { }
}
```
`seq` is assigned by Core, gap-free per run. `step_id` is the LangGraph node (or `null` for run-level events).

| `type` | Key `data` fields | UI effect |
|---|---|---|
| `run_started` | `goal`, `parsed_spec{budget, max_lead_time_days, max_suppliers, preferences[]}`, `plan_graph{nodes[], edges[]}` | Draw the graph, show editable spec chips |
| `step_started` | `label`, `kind` (llm/tool/wait/gate) | Node -> running (pulse) |
| `step_finished` | `status`, `duration_ms`, `rationale` | Node -> done, show one-line rationale |
| `tool_called` | `call_id`, `tool`, `arguments` | New row in the tool log (spinner) |
| `tool_result` | `call_id`, `tool`, `ok`, `duration_ms`, `summary`, `preview`, `error` | Complete the row (green/red) |
| `approval_required` | `gate_id`, `sequence_no`, `revision`, `payload_hash`, `selected_plan_id`, `plans[]`, `items[]`, `total`, `flags[]`, `budget` | Node -> amber "awaiting you", open Approval Card, toast + sound + tab title |
| `gate_edited` | `gate_id`, `revision`, `payload_hash`, `previous_hash`, `total`, `flags[]` | Animate hash change; approval button re-arms |
| `approved` | `gate_id`, `payload_hash`, `approved_by`, `approved_at` | Gate node -> green |
| `rejected` | `gate_id`, `comment`, `rejected_at`, `replan_count` | Show the comment on the node |
| `replanned` | `previous_gate_id`, `reason`, `constraint_deltas`, `reset_nodes[]` | Reset listed nodes to idle, show "constraint changed: lead time 3 -> 2" |
| `committed` | `gate_id`, `payload_hash`, `purchase_orders[]` | PO cards appear |
| `run_completed` | `duration_ms`, `summary{total_spend, po_count, savings_vs_baseline, narrative}` | Summary panel |
| `run_failed` | `code`, `message`, `retryable`, `failed_step_id`, `suggestions[]` | Error banner; `OUT_OF_SCOPE` shows suggestion chips |

(`step_finished`, `gate_edited` and `run_completed` extend the minimum set so the UI never has to infer state.)

**Example: `approval_required`**
```json
{
  "event_id": "5a1c...", "seq": 31, "type": "approval_required",
  "run_id": "2222...", "workspace_id": "1111...", "ts": "2026-12-12T09:00:15.100Z", "step_id": "approval_gate",
  "data": {
    "gate_id": "3333...", "sequence_no": 1, "revision": 1,
    "payload_hash": "sha256:fb0a1f4261f45909bf655415fe313ce669000834af236265425f72a44fee3e8c",
    "selected_plan_id": "balanced", "budget": 50000000, "total": 32050000,
    "plans": [
      { "plan_id": "cheapest", "total_cost": 31400000, "lead_time_days": 3, "supplier_count": 2, "savings_vs_baseline": 3800000, "uncovered_qty": 0, "duplicate_of": null },
      { "plan_id": "fastest",  "total_cost": 34900000, "lead_time_days": 1, "supplier_count": 3, "savings_vs_baseline": 300000,  "uncovered_qty": 0, "duplicate_of": null },
      { "plan_id": "balanced", "total_cost": 32050000, "lead_time_days": 3, "supplier_count": 3, "savings_vs_baseline": 3150000, "uncovered_qty": 0, "duplicate_of": null }
    ],
    "items": [ { "supplier_id": "aaaa...", "supplier_name": "CV Sumber Pangan", "product_id": "dddd...", "sku": "RICE-5KG", "quantity": 300, "unit_price": 62000, "lead_time_days": 2, "line_total": 18600000 } ],
    "flags": [ { "code": "NEW_SUPPLIER", "severity": "warn", "message": "UD Berkah Tani has no purchase history.", "evidence": { "supplier_id": "cccc..." } } ]
  }
}
```

**Example: `replanned`**
```json
{ "type": "replanned", "step_id": null,
  "data": { "previous_gate_id": "3333...", "reason": "Human asked for max lead time of 2 days",
            "constraint_deltas": { "max_lead_time_days": { "from": 3, "to": 2 } },
            "reset_nodes": ["optimize", "policy_check", "approval_gate"] } }
```
*Constraint deltas are produced by the LLM but **validated against a whitelist** (`budget`, `max_lead_time_days`, `max_suppliers`, `excluded_supplier_ids`, `preferred_supplier_ids`, `overbuy_pct`) and clamped to sane ranges before use. Anything else is ignored and mentioned in `reason`.*

---

## 10. Human-in-the-loop gate: cryptographic enforcement

### 10.1 What is hashed

The hash covers **everything that determines what will be bought**, and is bound to a specific workspace, run and gate so an approval can never be replayed elsewhere.

```json
{
  "v": 1,
  "workspace_id": "<uuid>", "run_id": "<uuid>", "gate_id": "<uuid>",
  "currency": "IDR",
  "items": [ { "supplier_id": "<uuid>", "sku": "RICE-5KG", "quantity": 300, "unit_price": 62000, "lead_time_days": 2 } ],
  "total": 32050000
}
```

### 10.2 Canonicalisation (must be byte-identical in C#, Python and TypeScript)

1. Only the fields above (`product_id`, `supplier_name`, `line_total` and plan metadata are **not** hashed).
2. **Object keys sorted ascending, ordinal (byte) order**, at every level.
3. **No whitespace** (`separators=(",",":")`).
4. **Numbers are integers only** (IDR has no decimals; no floats anywhere). `total = sum(quantity x unit_price)` as 64-bit integer, computed by Core, never accepted from clients.
5. `items` sorted by `(supplier_id, sku)`, ordinal, lower-case UUIDs.
6. UTF-8 encoding. SKUs are restricted to `^[A-Z0-9-]{2,32}$` (DB `CHECK`) so no string escaping can differ between languages.
7. `payload_hash = "sha256:" + lowercase_hex(SHA-256(canonical_bytes))`.

Example canonical form for gate 1 of the golden run:
```
{"currency":"IDR","gate_id":"33333333-3333-4333-8333-333333333333","items":[{"lead_time_days":2,"quantity":120,"sku":"OIL-2L","supplier_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","unit_price":34500},{"lead_time_days":2,"quantity":300,"sku":"RICE-5KG","supplier_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","unit_price":62000},{"lead_time_days":1,"quantity":100,"sku":"RICE-5KG","supplier_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","unit_price":63500},{"lead_time_days":3,"quantity":200,"sku":"SUGAR-1KG","supplier_id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","unit_price":14800}],"run_id":"22222222-2222-4222-8222-222222222222","total":32050000,"v":1,"workspace_id":"11111111-1111-4111-8111-111111111111"}
```
hash `sha256:fb0a1f4261f45909bf655415fe313ce669000834af236265425f72a44fee3e8c`. **Four test vectors** (including shuffled-order input and a one-unit edit that must change the hash) are in [`contracts/hash-test-vectors.json`](contracts/hash-test-vectors.json). **Every language implementation must pass them in CI.**

C# sketch (`System.Text.Json`, hand-ordered keys; use `JavaScriptEncoder.UnsafeRelaxedJsonEscaping`):
```csharp
var items = p.Items.OrderBy(i => i.SupplierId, StringComparer.Ordinal).ThenBy(i => i.Sku, StringComparer.Ordinal);
using var ms = new MemoryStream();
using (var w = new Utf8JsonWriter(ms, new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping })) {
  w.WriteStartObject();
  w.WriteString("currency", "IDR"); w.WriteString("gate_id", p.GateId);
  w.WriteStartArray("items");
  foreach (var i in items) { w.WriteStartObject();
    w.WriteNumber("lead_time_days", i.LeadTimeDays); w.WriteNumber("quantity", i.Quantity);
    w.WriteString("sku", i.Sku); w.WriteString("supplier_id", i.SupplierId); w.WriteNumber("unit_price", i.UnitPrice);
    w.WriteEndObject(); }
  w.WriteEndArray();
  w.WriteString("run_id", p.RunId); w.WriteNumber("total", p.Total); w.WriteNumber("v", 1); w.WriteString("workspace_id", p.WorkspaceId);
  w.WriteEndObject();
}
var hash = "sha256:" + Convert.ToHexString(SHA256.HashData(ms.ToArray())).ToLowerInvariant();
```

### 10.3 Lifecycle

| Moment | What Core does | Stored in `core.approval_gates` |
|---|---|---|
| **Gate created** (`/internal/tools/gates`) | Re-derives items and flags from its own data (client-supplied values ignored), computes hash for the selected plan | `draft_items`, `payload_hash`, `revision=1`, `status=pending` |
| **Human edits / selects plan** | Re-prices from quotes, validates MOQ/capacity, recomputes hash | new `draft_items`, new `payload_hash`, `revision+1`; `approved_*`, `acknowledged_flags` cleared; event `gate_edited` |
| **Approve** | Requires `status=pending`, `revision` equal to current, request `payload_hash` equal to **stored** `payload_hash`, all `high` flags acknowledged | `status=approved`, `approved_hash = payload_hash`, `approved_by`, `approved_at`, `acknowledged_flags`, `approval_signature` |
| **Commit** (`commit_purchase_orders`) | See 10.4 | `status=committed`, `committed_at`; `purchase_orders.committed_hash` |
| **Reject** | `status=rejected`; the replan creates a **new gate** (`parent_gate_id`, `sequence_no+1`), so an old approval can never carry over | `rejected_comment`, `rejected_at` |

**Approval signature** (tamper-evidence even against direct DB writes):
`approval_signature = hex(HMAC_SHA256(APPROVAL_HMAC_KEY, "{gate_id}|{revision}|{approved_hash}|{approved_by}|{approved_at ISO-8601 UTC ms}"))`

### 10.4 Verification at commit (all must pass, otherwise `409` and nothing is written)

1. Gate belongs to the caller's workspace and the run.
2. `status == 'approved'` (else `GATE_NOT_APPROVED`; if already `committed` and the idempotency key matches, return the existing POs with `already_committed:true`).
3. Request `payload_hash == approved_hash` (else `HASH_MISMATCH`).
4. **Recompute** the hash from the stored `draft_items` and compare to `approved_hash` (detects any out-of-band modification).
5. Recompute the HMAC signature and compare (constant time).
6. Insert `purchase_orders` + `po_items` in **one transaction**, status -> `committed`. Unique `(gate_id, supplier_id)` and unique `idempotency_key` make retries safe.
7. Database trigger `enforce_gate_approved` re-checks (status = approved, `approved_hash = payload_hash`, `committed_hash = approved_hash`) on every PO insert.

### 10.5 Threat model (our answer to "could the agent cheat?")

| Attack | Defence |
|---|---|
| Agent commits without approval | Step 2 + DB trigger; the agent has no write path except this endpoint |
| Agent (or prompt injection) changes items after approval | Commit takes **no items**; it reads the approved draft. `freeze_approved_gate` trigger blocks edits to approved rows |
| Human approves a stale view | `revision` + `payload_hash` in the approve request must equal the current draft (`409 REVISION_STALE / HASH_MISMATCH`) |
| Approval replayed on another gate / run / workspace | `gate_id`, `run_id`, `workspace_id` are inside the hash and the HMAC |
| Double click / retry / duplicate resume | Idempotency keys, unique constraints, resume is idempotent |
| Price tampering through the edit API | Client sends no prices; Core re-prices from quotes |
| DB row tampered by someone with SQL access | Recomputed hash (4) and HMAC (5) fail |
| LLM hallucinates a number | Totals, flags, hashes come from deterministic code; LLM output is parsed into a typed spec and validated |

---

## 11. Optimiser (OR-Tools, Core)

Solver: Google OR-Tools **MPSolver, SCIP backend** (fallback CBC), time limit 2 s per plan, three plans solved in parallel, hard cap 3 s per request (`504` -> agent uses its greedy fallback and labels the plan "fallback" in the UI).

### Inputs
* **Shortfalls** `K`: SKUs with quantity `q_k >= 1` still to buy (`demand + safety_stock - on_hand - inbound`).
* **Offers** `O_k` per SKU: one per supplier; price `p_o` (IDR/unit), `moq_o`, `cap_o` (units available), lead time `L_o` (days), supplier reliability `r_s in [0,1]`. Source: live quote if present, else catalog price.
* **Constraints**: budget `B`, optional lead-time cap `Lmax`, supplier cap `Nmax` (default 3), over-buy tolerance `rho` (default 0.10), per-supplier minimum order value `V_s`, excluded/preferred suppliers.
* **Pre-filter**: drop offers with `L_o > Lmax`, excluded suppliers, out-of-stock quotes.

### Variables
`x_o` integer >= 0 (units bought from offer o) · `y_o` in {0,1} (offer used) · `z_s` in {0,1} (supplier used) · `u_k` integer >= 0 (uncovered units, slack) · `T` >= 0 continuous (plan lead time).

### Constraints
```
(1) coverage      sum_{o in O_k} x_o + u_k >= q_k                       for each k
(2) over-buy cap  sum_{o in O_k} x_o <= ceil(q_k * (1 + rho))            for each k
(3) MOQ/capacity  moq_o * y_o <= x_o <= cap_o * y_o                      for each o
(4) supplier link y_o <= z_s(o)                                          for each o
(5) supplier cap  sum_s z_s <= Nmax
(6) budget        sum_o p_o * x_o <= B
(7) min order     sum_{o of s} p_o * x_o >= V_s * z_s                    for each s with V_s > 0
(8) lead time     T >= L_o * y_o                                         for each o
```
`u_k` keeps the model **always feasible**; any uncovered quantity is reported and raises `UNCOVERED_DEMAND`.

### Objective (minimise)
```
J = w_c * C/C_ref + w_t * T/T_ref + w_r * R/C_ref + w_s * S/Nmax + 100 * sum_k(u_k) / sum_k(q_k)

C = sum_o p_o x_o                  total cost
R = sum_o (1 - r_s(o)) p_o x_o     risk-weighted spend
S = sum_s z_s                      number of suppliers
C_ref = sum_k q_k * min_{o in O_k} p_o     (price floor; > 0)
T_ref = max(1, max_o L_o)
```
| Plan | `w_c` (cost) | `w_t` (lead time) | `w_r` (risk) | `w_s` (suppliers) | Intent |
|---|---|---|---|---|---|
| `cheapest` | 1.00 | 0.02 | 0.05 | 0.02 | Minimum spend (tiny lead-time tie-break) |
| `fastest` | 0.15 | 1.00 | 0.05 | 0.02 | Minimum lead time, cost as tie-break |
| `balanced` | 0.55 | 0.30 | 0.10 | 0.05 | Default selection |

Post-processing: identical plans are de-duplicated (`duplicate_of`); `baseline` = every SKU bought from `products.preferred_supplier_id` at its quoted/catalog price, rounded up to MOQ (status quo); `savings_vs_baseline = baseline - C`.
**Binding constraints** are reported for explainability: budget (spend >= 98% of `B`), `max_suppliers` (`S == Nmax`), `capacity` (any `x_o == cap_o`), `moq` (any `x_o == moq_o`), `lead_time_filter` (offers removed), `min_order_value`.

### Output (excerpt)
```json
{
  "solver": "SCIP", "solve_ms": 184,
  "baseline": { "total_cost": 35200000, "description": "Preferred supplier for every SKU" },
  "plans": [ {
    "plan_id": "balanced", "status": "OPTIMAL", "duplicate_of": null, "objective": 0.7312,
    "totals": { "total_cost": 32050000, "lead_time_days": 3, "supplier_count": 3, "risk_weighted_spend": 2410000, "savings_vs_baseline": 3150000, "savings_pct": 8.9 },
    "items": [ { "supplier_id": "aaaa...", "product_id": "dddd...", "sku": "RICE-5KG", "quantity": 300, "unit_price": 62000, "lead_time_days": 2, "line_total": 18600000 } ],
    "uncovered": [],
    "binding_constraints": [ { "type": "capacity", "detail": "CV Sumber Pangan RICE-5KG at capacity (300)" } ]
  } ]
}
```
**Greedy fallback (Agent Service, used on solver timeout/error):** for each SKU, choose the cheapest offer satisfying `Lmax`, round up to MOQ, spill the remainder to the next cheapest within capacity, stop adding suppliers at `Nmax`, trim by budget (largest lines first). Returned as one plan `balanced` with `status:"FEASIBLE"` and a UI badge "fallback plan".

---

## 12. Reliability design

| Risk | Mitigation |
|---|---|
| LLM slow or down | Provider chain (primary -> fallback model/provider) with 15 s timeout and tenacity retry; `agent.llm_cache` record/replay keyed by `sha256(model + canonical request)`; **demo-mode replay** of a recorded run for the sample goals |
| LLM returns junk | Structured output (Pydantic) with one repair retry; whitelist + clamp on constraint deltas; otherwise `run_failed OUT_OF_SCOPE` with suggestion chips |
| Agent process restarts mid-run | LangGraph PostgresSaver checkpoint after every node; Core's watchdog re-posts `resume` if a run is silent for 90 s |
| Tool/network blips | Agent retries 502/503/timeouts 3x with exponential backoff; mutating calls carry idempotency keys |
| Webhooks lost or late | Quotes polled with 20 s deadline then continue with partial quotes; simulator retries 3x; webhook handlers idempotent |
| Browser disconnect | SignalR auto-reconnect + `after_seq` catch-up; the run is server-side and never depends on the tab |
| Concurrent judges | `workspace_id` everywhere, composite FKs, one active run per workspace, per-workspace quotas |
| Cold start / empty data | Seed on workspace creation (`/seed/demo-seed.json`), health checks, always-on instances, post-deploy smoke test |

---

## 13. Quality gates

* **Contract-first**: `scripts/validate_contracts.py` runs in CI (OpenAPI validity, event fixture vs JSON Schema, hash vectors).
* **Mocks**: Prism serves `core.openapi.yaml` (port 4010) so frontend and agent develop before Core exists; the frontend plays `golden-run.events.jsonl` through a `MockTransport`.
* **Tests**: .NET unit tests (hash canonicalisation vs vectors, optimiser fixtures, gate state machine), `pytest` (graph nodes, evaluation scenarios, replan whitelist), Playwright golden path against the deployed URL, `tests/db_smoke.sql` for DB-level guarantees.
