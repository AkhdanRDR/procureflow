/** Classification of a step node in the procurement execution DAG. */
export type NodeKind = "llm" | "tool" | "wait" | "gate";

/** High-level lifecycle state of a procurement run. */
export type RunLifecycleStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "committing"
  | "completed"
  | "failed"
  | "cancelled";

/** A single vertex in the run's execution plan graph. */
export interface PlanGraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Associated tool identifier when `kind === "tool"`, otherwise `null`. */
  tool: string | null;
}

/** Directed dependency edge between two `PlanGraphNode` IDs. */
export interface PlanGraphEdge {
  from: string;
  to: string;
}

/** Structured procurement constraints extracted from the user's goal. */
export interface ParsedSpec {
  budget: number;
  max_lead_time_days: number;
  max_suppliers: number;
  preferences: string[];
}

/** Candidate sourcing strategy presented at an approval gate. */
export interface PlanOption {
  plan_id: "cheapest" | "fastest" | "balanced" | (string & {});
  total_cost: number;
  lead_time_days: number;
  supplier_count: number;
  savings_vs_baseline: number;
  uncovered_qty: number;
  duplicate_of: string | null;
}

/** Line item belonging to a quoted procurement plan. */
export interface QuoteLineItem {
  supplier_id: string;
  sku: string;
  quantity: number;
  unit_price: number;
  lead_time_days: number;
  product_id: string;
  supplier_name: string;
  line_total: number;
}

/** Automated policy/compliance check finding attached to a gate payload. */
export interface PolicyFlag {
  code: string;
  severity: "info" | "warn" | "high" | "error";
  message: string;
  evidence?: Record<string, unknown>;
}

/** Purchase order created after human approval is committed. */
export interface CommittedPO {
  po_id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  total: number;
  status: string;
}

/**
 * Payload map keyed by `RunEvent["type"]`.
 * Add new backend event types here so `RunEvent` and store reducers stay exhaustively typed.
 */
export interface EventDataMap {
  run_started: {
    goal: string;
    parsed_spec: ParsedSpec;
    plan_graph: {
      nodes: PlanGraphNode[];
      edges: PlanGraphEdge[];
    };
  };
  step_started: {
    label: string;
    kind: NodeKind;
  };
  step_finished: {
    status: "ok" | "error" | (string & {});
    duration_ms: number;
    rationale: string;
  };
  tool_called: {
    call_id: string;
    tool: string;
    arguments: Record<string, unknown>;
  };
  tool_result: {
    call_id: string;
    tool: string;
    ok: boolean;
    duration_ms: number;
    summary: string;
    preview: Record<string, unknown> | null;
    error: string | null;
  };
  approval_required: {
    gate_id: string;
    sequence_no: number;
    revision: number;
    payload_hash: string;
    selected_plan_id: string;
    plans: PlanOption[];
    items: QuoteLineItem[];
    total: number;
    flags: PolicyFlag[];
    budget: number;
  };
  gate_edited: {
    gate_id: string;
    revision: number;
    payload_hash: string;
    previous_hash: string;
    total: number;
    flags: PolicyFlag[];
  };
  approved: {
    gate_id: string;
    payload_hash: string;
    approved_by: string;
    approved_at: string;
  };
  rejected: {
    gate_id: string;
    comment: string;
    rejected_at: string;
    replan_count: number;
  };
  replanned: {
    previous_gate_id: string;
    reason: string;
    constraint_deltas: Record<string, { from: unknown; to: unknown }>;
    reset_nodes: string[];
  };
  committed: {
    gate_id: string;
    payload_hash: string;
    purchase_orders: CommittedPO[];
  };
  run_completed: {
    duration_ms: number;
    summary: {
      total_spend: number;
      po_count: number;
      savings_vs_baseline: number;
      narrative: string;
    };
  };
  run_failed: {
    code: string;
    message: string;
    retryable: boolean;
    failed_step_id: string | null;
    suggestions?: string[];
  };
}

/** Union of all valid run event discriminator strings. */
export type RunEventType = keyof EventDataMap;

/**
 * Discriminated union of all run lifecycle events emitted by the backend
 * or replayed from recorded NDJSON fixtures.
 */
export type RunEvent = {
  [K in RunEventType]: {
    event_id: string;
    seq: number;
    type: K;
    run_id: string;
    workspace_id: string;
    ts: string;
    step_id: string | null;
    data: EventDataMap[K];
  };
}[RunEventType];

/** Single line entry from a recorded `.events.jsonl` fixture file. */
export interface RecordedFixtureLine {
  /** Simulated delay (in ms at 1x speed) before emitting `event`. */
  delay_ms: number;
  event: RunEvent;
}

/** Connection state reported by any `EventTransport` implementation. */
export type TransportStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "paused"
  | "disconnected"
  | "error";

/**
 * Transport-agnostic contract for streaming `RunEvent`s for a given run.
 * Implementations (mock replay, SignalR, SSE) should manage their own connection
 * lifecycle and clean up resources on `disconnect()`.
 */
export interface EventTransport {
  connect(
    runId: string,
    onEvent: (event: RunEvent) => void,
    onStatusChange?: (status: TransportStatus) => void
  ): void;
  disconnect(): void;
}
