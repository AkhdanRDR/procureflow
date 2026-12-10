-- =====================================================================================================
-- ProcureFlow  |  PostgreSQL 16  |  DB-first source of truth (no ORM migrations)
-- Applied automatically by docker-compose (/docker-entrypoint-initdb.d). Owner: Member 2; Member 3 reviews.
--   core       Core API (ASP.NET Core)     domain data, approval gates, purchase orders, audit trail
--   agent      Agent Service (FastAPI)     LangGraph checkpoints (created by PostgresSaver.setup()), LLM cache, eval results
--   simulator  Supplier Simulator (C#)     RFQ/PO simulation state
-- No cross-schema foreign keys by design: services only talk over HTTP.
-- Money = integer IDR (bigint). Every core table carries workspace_id; composite FKs make cross-workspace
-- references impossible. HITL hash rules: DESIGN.md section 10.
-- =====================================================================================================

CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS agent;
CREATE SCHEMA IF NOT EXISTS simulator;

-- ---- service roles (DEV passwords only; production: scripts/set-db-passwords.sh) ---------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'core_svc')  THEN CREATE ROLE core_svc  LOGIN PASSWORD 'core_dev_pw';  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agent_svc') THEN CREATE ROLE agent_svc LOGIN PASSWORD 'agent_dev_pw'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sim_svc')   THEN CREATE ROLE sim_svc   LOGIN PASSWORD 'sim_dev_pw';   END IF;
END $$;

ALTER ROLE core_svc  SET search_path = core;
ALTER ROLE agent_svc SET search_path = agent;
ALTER ROLE sim_svc   SET search_path = simulator;

GRANT USAGE ON SCHEMA core TO core_svc;
GRANT USAGE ON SCHEMA simulator TO sim_svc;
GRANT USAGE, CREATE ON SCHEMA agent TO agent_svc;   -- LangGraph creates checkpoint tables here

ALTER DEFAULT PRIVILEGES IN SCHEMA core      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO core_svc;
ALTER DEFAULT PRIVILEGES IN SCHEMA core      GRANT USAGE, SELECT ON SEQUENCES TO core_svc;
ALTER DEFAULT PRIVILEGES IN SCHEMA simulator GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sim_svc;
ALTER DEFAULT PRIVILEGES IN SCHEMA simulator GRANT USAGE, SELECT ON SEQUENCES TO sim_svc;
ALTER DEFAULT PRIVILEGES IN SCHEMA agent     GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO agent_svc;
ALTER DEFAULT PRIVILEGES IN SCHEMA agent     GRANT USAGE, SELECT ON SEQUENCES TO agent_svc;

-- =====================================================================================================
-- CORE
-- =====================================================================================================
CREATE OR REPLACE FUNCTION core.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TABLE core.workspaces (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label            text        NOT NULL DEFAULT 'Demo workspace',
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_seen_at     timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL DEFAULT now() + interval '7 days',
  seeded_at        timestamptz,
  seed_version     int         NOT NULL DEFAULT 1,
  daily_run_quota  int         NOT NULL DEFAULT 30 CHECK (daily_run_quota >= 0)
);

CREATE TABLE core.suppliers (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  name             text NOT NULL,
  email            text,
  reliability      numeric(3,2) NOT NULL DEFAULT 0.90 CHECK (reliability BETWEEN 0 AND 1),
  is_new           boolean NOT NULL DEFAULT false,           -- no purchase history -> NEW_SUPPLIER flag
  payment_terms    text    NOT NULL DEFAULT 'NET30',
  min_order_value  bigint  NOT NULL DEFAULT 0 CHECK (min_order_value >= 0),
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, name)
);

CREATE TABLE core.products (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id          uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  sku                   text NOT NULL CHECK (sku ~ '^[A-Z0-9-]{2,32}$'),   -- restricted charset keeps canonical JSON escape-free
  name                  text NOT NULL,
  unit                  text NOT NULL DEFAULT 'pcs',
  safety_stock          int  NOT NULL DEFAULT 0 CHECK (safety_stock >= 0),
  avg_price_90d         bigint NOT NULL CHECK (avg_price_90d >= 0),         -- PRICE_ANOMALY baseline
  preferred_supplier_id uuid,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, sku),
  FOREIGN KEY (workspace_id, preferred_supplier_id) REFERENCES core.suppliers (workspace_id, id)
);

CREATE TABLE core.supplier_offers (          -- catalog / list prices; live quotes arrive via core.quotes
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  supplier_id    uuid NOT NULL,
  product_id     uuid NOT NULL,
  unit_price     bigint NOT NULL CHECK (unit_price > 0),
  moq            int    NOT NULL DEFAULT 1 CHECK (moq >= 1),
  capacity       int    NOT NULL CHECK (capacity >= 0),
  lead_time_days int    NOT NULL CHECK (lead_time_days >= 0),
  UNIQUE (workspace_id, supplier_id, product_id),
  FOREIGN KEY (workspace_id, supplier_id) REFERENCES core.suppliers (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, product_id)  REFERENCES core.products  (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE core.inventory (
  workspace_id uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  product_id   uuid NOT NULL,
  on_hand      int  NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  inbound      int  NOT NULL DEFAULT 0 CHECK (inbound >= 0),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, product_id),
  FOREIGN KEY (workspace_id, product_id) REFERENCES core.products (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE core.orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  order_no      text NOT NULL,
  customer_name text NOT NULL,
  due_date      date NOT NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','fulfilled','cancelled')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, order_no)
);

CREATE TABLE core.order_lines (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  order_id     uuid NOT NULL,
  product_id   uuid NOT NULL,
  quantity     int  NOT NULL CHECK (quantity > 0),
  FOREIGN KEY (workspace_id, order_id)   REFERENCES core.orders   (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, product_id) REFERENCES core.products (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE core.agent_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  goal          text NOT NULL CHECK (char_length(goal) BETWEEN 5 AND 500),
  parsed_spec   jsonb,
  status        text NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued','running','awaiting_approval','committing','completed','failed','cancelled')),
  current_step  text,
  replan_count  int  NOT NULL DEFAULT 0 CHECK (replan_count BETWEEN 0 AND 3),
  last_seq      int  NOT NULL DEFAULT 0,
  created_by    text NOT NULL DEFAULT 'guest',
  error         jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  UNIQUE (workspace_id, id)
);
CREATE INDEX ix_runs_ws_created ON core.agent_runs (workspace_id, created_at DESC);
CREATE UNIQUE INDEX ux_one_active_run_per_workspace ON core.agent_runs (workspace_id)
  WHERE status IN ('queued','running','awaiting_approval','committing');
CREATE TRIGGER trg_runs_touch BEFORE UPDATE ON core.agent_runs FOR EACH ROW EXECUTE FUNCTION core.touch_updated_at();

CREATE TABLE core.run_events (
  workspace_id uuid   NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  run_id       uuid   NOT NULL,
  seq          int    NOT NULL,
  event_id     uuid   NOT NULL DEFAULT gen_random_uuid(),
  type         text   NOT NULL,
  step_id      text,
  data         jsonb  NOT NULL,
  ts           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, seq),
  FOREIGN KEY (workspace_id, run_id) REFERENCES core.agent_runs (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE core.quote_batches (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  run_id       uuid NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partial','complete','timeout')),
  expected     int  NOT NULL CHECK (expected >= 0),            -- suppliers asked
  received     int  NOT NULL DEFAULT 0,
  requested_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, run_id) REFERENCES core.agent_runs (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE core.quotes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  batch_id       uuid NOT NULL,
  supplier_id    uuid NOT NULL,
  product_id     uuid NOT NULL,
  status         text NOT NULL CHECK (status IN ('quoted','out_of_stock','declined')),
  unit_price     bigint CHECK (unit_price > 0),
  moq            int,
  available_qty  int,
  lead_time_days int,
  valid_until    timestamptz,
  delivery_id    text,                                         -- webhook idempotency key
  received_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, supplier_id, product_id),
  FOREIGN KEY (workspace_id, batch_id)    REFERENCES core.quote_batches (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, supplier_id) REFERENCES core.suppliers     (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, product_id)  REFERENCES core.products      (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE core.approval_gates (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  run_id             uuid NOT NULL,
  parent_gate_id     uuid,                                     -- previous gate when this one is the result of reject -> replan
  sequence_no        int  NOT NULL DEFAULT 1,                  -- 1 = first gate of the run, +1 per replan
  revision           int  NOT NULL DEFAULT 1,                  -- +1 on every edit / select-plan while pending
  status             text NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','approved','rejected','committed','superseded','expired')),
  plans              jsonb  NOT NULL,                          -- the 3 optimiser plans (summary + items + binding constraints)
  selected_plan_id   text   NOT NULL,
  draft_items        jsonb  NOT NULL,                          -- what the human is approving; commit reads ONLY this
  total              bigint NOT NULL CHECK (total >= 0),
  flags              jsonb  NOT NULL DEFAULT '[]',
  payload_hash       text   NOT NULL CHECK (payload_hash ~ '^sha256:[0-9a-f]{64}$'),   -- hash of the CURRENT draft
  approved_hash      text   CHECK (approved_hash IS NULL OR approved_hash ~ '^sha256:[0-9a-f]{64}$'),
  acknowledged_flags jsonb  NOT NULL DEFAULT '[]',
  approval_signature text,                                     -- HMAC over gate|revision|hash|approver|time
  approved_by        text,
  approved_at        timestamptz,
  rejected_comment   text,
  rejected_at        timestamptz,
  committed_at       timestamptz,
  expires_at         timestamptz NOT NULL DEFAULT now() + interval '1 hour',
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, run_id) REFERENCES core.agent_runs (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, parent_gate_id) REFERENCES core.approval_gates (workspace_id, id),
  CONSTRAINT approved_requires_evidence CHECK (
    status NOT IN ('approved','committed')
    OR (approved_hash IS NOT NULL AND approved_by IS NOT NULL AND approved_at IS NOT NULL AND approval_signature IS NOT NULL))
);
CREATE UNIQUE INDEX ux_one_pending_gate_per_run ON core.approval_gates (run_id) WHERE status = 'pending';
CREATE INDEX ix_gates_run ON core.approval_gates (workspace_id, run_id, sequence_no);
CREATE TRIGGER trg_gates_touch BEFORE UPDATE ON core.approval_gates FOR EACH ROW EXECUTE FUNCTION core.touch_updated_at();

-- Defence in depth: an approved/committed gate is immutable, whatever the application code does.
CREATE OR REPLACE FUNCTION core.freeze_approved_gate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('approved','committed') THEN
    IF NEW.draft_items   IS DISTINCT FROM OLD.draft_items
    OR NEW.payload_hash  IS DISTINCT FROM OLD.payload_hash
    OR NEW.approved_hash IS DISTINCT FROM OLD.approved_hash
    OR NEW.total         IS DISTINCT FROM OLD.total
    OR NEW.revision      IS DISTINCT FROM OLD.revision THEN
      RAISE EXCEPTION 'GATE_FROZEN: approved gate % cannot be modified', OLD.id USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status = 'approved' AND NEW.status NOT IN ('approved','committed') THEN
      RAISE EXCEPTION 'GATE_FROZEN: approved gate % cannot change status to %', OLD.id, NEW.status USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status = 'committed' AND NEW.status <> 'committed' THEN
      RAISE EXCEPTION 'GATE_FROZEN: committed gate % is final', OLD.id USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_gates_freeze BEFORE UPDATE ON core.approval_gates FOR EACH ROW EXECUTE FUNCTION core.freeze_approved_gate();

CREATE TABLE core.purchase_orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  run_id          uuid NOT NULL,
  gate_id         uuid NOT NULL,
  supplier_id     uuid NOT NULL,
  po_number       text NOT NULL,
  currency        text NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  total           bigint NOT NULL CHECK (total >= 0),
  status          text NOT NULL DEFAULT 'committed' CHECK (status IN ('committed','sent','acknowledged','failed')),
  idempotency_key text NOT NULL UNIQUE,
  committed_hash  text NOT NULL CHECK (committed_hash ~ '^sha256:[0-9a-f]{64}$'),
  sent_at         timestamptz,
  acknowledged_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, po_number),
  UNIQUE (gate_id, supplier_id),
  FOREIGN KEY (workspace_id, run_id)      REFERENCES core.agent_runs     (workspace_id, id),
  FOREIGN KEY (workspace_id, gate_id)     REFERENCES core.approval_gates (workspace_id, id),
  FOREIGN KEY (workspace_id, supplier_id) REFERENCES core.suppliers      (workspace_id, id)
);

CREATE TABLE core.po_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  po_id          uuid NOT NULL,
  product_id     uuid NOT NULL,
  sku            text NOT NULL,
  quantity       int  NOT NULL CHECK (quantity > 0),
  unit_price     bigint NOT NULL CHECK (unit_price > 0),
  lead_time_days int  NOT NULL CHECK (lead_time_days >= 0),
  line_total     bigint GENERATED ALWAYS AS (quantity::bigint * unit_price) STORED,
  FOREIGN KEY (workspace_id, po_id)      REFERENCES core.purchase_orders (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, product_id) REFERENCES core.products        (workspace_id, id)
);

-- Defence in depth: a PO row can only be created for a gate that is approved with approved_hash = payload_hash.
CREATE OR REPLACE FUNCTION core.enforce_gate_approved() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE g core.approval_gates%ROWTYPE;
BEGIN
  SELECT * INTO g FROM core.approval_gates WHERE id = NEW.gate_id AND workspace_id = NEW.workspace_id;
  IF NOT FOUND OR g.status <> 'approved' OR g.approved_hash IS NULL OR g.approved_hash <> g.payload_hash
     OR NEW.committed_hash <> g.approved_hash THEN
    RAISE EXCEPTION 'GATE_NOT_APPROVED: gate % is not approved or hash mismatch', NEW.gate_id USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_po_requires_approval BEFORE INSERT ON core.purchase_orders FOR EACH ROW EXECUTE FUNCTION core.enforce_gate_approved();

CREATE TABLE core.audit_logs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES core.workspaces(id) ON DELETE CASCADE,
  run_id       uuid,
  actor_type   text NOT NULL CHECK (actor_type IN ('human','agent','system')),
  actor_id     text NOT NULL,
  action       text NOT NULL,                                  -- e.g. tool.optimize, gate.approve, po.commit
  entity_type  text,
  entity_id    uuid,
  payload_hash text,
  details      jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_ws_time ON core.audit_logs (workspace_id, created_at DESC);
CREATE INDEX ix_audit_run ON core.audit_logs (run_id, id);

CREATE OR REPLACE FUNCTION core.audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.allow_audit_purge', true) = 'on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'AUDIT_IMMUTABLE: audit_logs is append-only' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON core.audit_logs FOR EACH ROW EXECUTE FUNCTION core.audit_immutable();

-- ---- 1-click reset: wipes everything except the workspace row; Core then re-seeds from /seed/demo-seed.json -----
CREATE OR REPLACE FUNCTION core.reset_workspace_data(p_ws uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('app.allow_audit_purge', 'on', true);          -- transaction-local
  DELETE FROM core.audit_logs      WHERE workspace_id = p_ws;
  DELETE FROM core.purchase_orders WHERE workspace_id = p_ws;       -- cascades po_items
  DELETE FROM core.approval_gates  WHERE workspace_id = p_ws;
  DELETE FROM core.run_events      WHERE workspace_id = p_ws;
  DELETE FROM core.quotes          WHERE workspace_id = p_ws;
  DELETE FROM core.quote_batches   WHERE workspace_id = p_ws;
  DELETE FROM core.agent_runs      WHERE workspace_id = p_ws;
  DELETE FROM core.order_lines     WHERE workspace_id = p_ws;
  DELETE FROM core.orders          WHERE workspace_id = p_ws;
  DELETE FROM core.inventory       WHERE workspace_id = p_ws;
  DELETE FROM core.supplier_offers WHERE workspace_id = p_ws;
  UPDATE core.products SET preferred_supplier_id = NULL WHERE workspace_id = p_ws;
  DELETE FROM core.products        WHERE workspace_id = p_ws;
  DELETE FROM core.suppliers       WHERE workspace_id = p_ws;
  UPDATE core.workspaces SET seeded_at = NULL, last_seen_at = now(), expires_at = now() + interval '7 days' WHERE id = p_ws;
END $$;

CREATE OR REPLACE FUNCTION core.purge_expired_workspaces() RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  PERFORM set_config('app.allow_audit_purge', 'on', true);
  DELETE FROM core.purchase_orders WHERE workspace_id IN (SELECT id FROM core.workspaces WHERE expires_at < now());
  DELETE FROM core.approval_gates  WHERE workspace_id IN (SELECT id FROM core.workspaces WHERE expires_at < now());
  DELETE FROM core.workspaces WHERE expires_at < now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- =====================================================================================================
-- AGENT  (LangGraph's PostgresSaver creates checkpoints / checkpoint_writes / checkpoint_blobs here)
-- =====================================================================================================
CREATE TABLE agent.llm_cache (                -- record/replay: key = sha256(model + canonical request)
  cache_key    text PRIMARY KEY,
  model        text  NOT NULL,
  request      jsonb NOT NULL,
  response     jsonb NOT NULL,
  hits         int   NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_hit_at  timestamptz
);

CREATE TABLE agent.eval_runs (                -- results of the evaluation scenarios (Member 4)
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  suite        text NOT NULL,
  case_id      text NOT NULL,
  passed       boolean NOT NULL,
  latency_ms   int,
  details      jsonb NOT NULL DEFAULT '{}',
  git_sha      text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- =====================================================================================================
-- SIMULATOR  (workspace_id / *_ref are plain uuids: no FK into core)
-- =====================================================================================================
CREATE TABLE simulator.supplier_profiles (    -- "chaos knobs" per supplier, editable live during the demo
  workspace_id      uuid NOT NULL,
  supplier_ref      uuid NOT NULL,
  latency_ms_min    int  NOT NULL DEFAULT 400  CHECK (latency_ms_min >= 0),
  latency_ms_max    int  NOT NULL DEFAULT 2500 CHECK (latency_ms_max >= latency_ms_min),
  out_of_stock_rate numeric(3,2) NOT NULL DEFAULT 0.05 CHECK (out_of_stock_rate BETWEEN 0 AND 1),
  price_jitter_pct  numeric(4,2) NOT NULL DEFAULT 0.03 CHECK (price_jitter_pct BETWEEN 0 AND 1),
  failure_rate      numeric(3,2) NOT NULL DEFAULT 0.00 CHECK (failure_rate BETWEEN 0 AND 1),
  PRIMARY KEY (workspace_id, supplier_ref)
);

CREATE TABLE simulator.rfq_batches (
  id            uuid PRIMARY KEY,                -- = core.quote_batches.id
  workspace_id  uuid NOT NULL,
  callback_url  text NOT NULL,
  status        text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','done')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE simulator.rfq_quotes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id       uuid NOT NULL REFERENCES simulator.rfq_batches(id) ON DELETE CASCADE,
  workspace_id   uuid NOT NULL,
  supplier_ref   uuid NOT NULL,
  sku            text NOT NULL,
  requested_qty  int  NOT NULL,
  status         text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','delivered','failed')),
  quote_status   text CHECK (quote_status IN ('quoted','out_of_stock','declined')),
  unit_price     bigint, moq int, available_qty int, lead_time_days int,
  deliver_at     timestamptz NOT NULL,
  delivered_at   timestamptz,
  attempts       int NOT NULL DEFAULT 0
);
CREATE INDEX ix_rfq_due ON simulator.rfq_quotes (deliver_at) WHERE status = 'scheduled';

CREATE TABLE simulator.po_receipts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL,
  core_po_id     uuid NOT NULL UNIQUE,           -- idempotent receive
  supplier_ref   uuid NOT NULL,
  callback_url   text NOT NULL,
  status         text NOT NULL DEFAULT 'received' CHECK (status IN ('received','acknowledged','rejected')),
  payload        jsonb NOT NULL,
  received_at    timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz
);

CREATE TABLE simulator.webhook_deliveries (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  uuid NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('quotes','po_ack')),
  delivery_id   text NOT NULL,
  target_url    text NOT NULL,
  attempt       int  NOT NULL DEFAULT 1,
  http_status   int,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
