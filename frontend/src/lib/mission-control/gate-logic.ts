import { EventDataMap, ParsedSpec, QuoteLineItem } from "@/lib/transport";
import { NodeRuntimeState, StepStatus, ToolCallEntry } from "@/store/use-run-store";
import { PhaseDefinition } from "./constants";

export type ApprovalGateData = EventDataMap["approval_required"];

export interface ComputedLineItem extends QuoteLineItem {
  key: string;
}

export interface SupplierGroup {
  supplierId: string;
  supplierName: string;
  leadTimeDays: number;
  isNew: boolean;
  subtotal: number;
  items: ComputedLineItem[];
}

export interface DerivedPhaseState {
  phaseCalls: ToolCallEntry[];
  maxReplan: number;
  isWaiting: boolean;
  isError: boolean;
  isRunning: boolean;
  isDone: boolean;
  lastRationale?: string;
}

/** Projects gate line items with any local quantity overrides and recalculated line totals. */
export function computeGateLineItems(
  gate: ApprovalGateData,
  editedQuantities: Record<string, number>
): ComputedLineItem[] {
  return gate.items.map((item) => {
    const key = `${item.supplier_id}:${item.sku}`;
    const quantity = editedQuantities[key] ?? item.quantity;
    return {
      ...item,
      key,
      quantity,
      line_total: quantity * item.unit_price,
    };
  });
}

/**
 * Computes total cost for the active gate.
 * When switching to another plan without manual quantity edits, uses that plan's quoted total.
 */
export function computeGateTotal(
  gate: ApprovalGateData,
  activePlanId: string,
  selectedPlanOverride: string | null,
  editedQuantities: Record<string, number>,
  computedItems: ComputedLineItem[]
): number {
  const basePlan = gate.plans.find((p) => p.plan_id === activePlanId);
  if (
    selectedPlanOverride &&
    selectedPlanOverride !== gate.selected_plan_id &&
    Object.keys(editedQuantities).length === 0 &&
    basePlan
  ) {
    return basePlan.total_cost;
  }
  return computedItems.reduce((sum, item) => sum + item.line_total, 0);
}

/** Derives a visual fingerprint reflecting local plan switches or quantity edits before commit. */
export function computeGateFingerprint(
  gate: ApprovalGateData,
  localRevisionOffset: number,
  selectedPlanOverride: string | null
): string {
  if (localRevisionOffset === 0 && !selectedPlanOverride) {
    return gate.payload_hash;
  }
  const clean = gate.payload_hash.replace(/^sha256:/, "");
  const suffix = `${localRevisionOffset}${selectedPlanOverride?.slice(0, 2) ?? "ed"}`;
  return `sha256:${clean.slice(0, 8)}${suffix}${clean.slice(10)}`;
}

/** Groups quoted line items by supplier and marks suppliers flagged as `NEW_SUPPLIER`. */
export function groupItemsBySupplier(
  gate: ApprovalGateData,
  computedItems: ComputedLineItem[]
): SupplierGroup[] {
  const newSupplierIds = new Set(
    gate.flags
      .filter((f) => f.code === "NEW_SUPPLIER")
      .map((f) => String(f.evidence?.supplier_id ?? ""))
  );

  const groupsMap = new Map<string, SupplierGroup>();

  for (const item of computedItems) {
    const existing = groupsMap.get(item.supplier_id);
    if (existing) {
      existing.items.push(item);
      existing.subtotal += item.line_total;
      existing.leadTimeDays = Math.max(existing.leadTimeDays, item.lead_time_days);
    } else {
      groupsMap.set(item.supplier_id, {
        supplierId: item.supplier_id,
        supplierName: item.supplier_name,
        leadTimeDays: item.lead_time_days,
        isNew: newSupplierIds.has(item.supplier_id),
        subtotal: item.line_total,
        items: [item],
      });
    }
  }

  return Array.from(groupsMap.values());
}

export function areAllFlagsAcknowledged(
  gate: ApprovalGateData,
  acknowledgedFlags: Record<string, boolean>
): boolean {
  if (gate.flags.length === 0) return true;
  return gate.flags.every((f, idx) => Boolean(acknowledgedFlags[`${f.code}-${idx}`]));
}

/** Aggregates DAG node states and tool calls into a single UI-ready phase status. */
export function derivePhaseState(
  phase: PhaseDefinition,
  nodeStates: Record<string, NodeRuntimeState>,
  toolCalls: ToolCallEntry[]
): DerivedPhaseState {
  const phaseCalls = toolCalls.filter(
    (c) => c.stepId && phase.stepIds.includes(c.stepId)
  );
  const stepStatuses: StepStatus[] = phase.stepIds.map(
    (id) => nodeStates[id]?.status ?? "idle"
  );
  const maxReplan = Math.max(
    0,
    ...phase.stepIds.map((id) => nodeStates[id]?.replanCount ?? 0)
  );

  const isWaiting = stepStatuses.includes("awaiting_you");
  const isError =
    stepStatuses.includes("error") || stepStatuses.includes("rejected");
  const isRunning = stepStatuses.includes("running");
  const isDone =
    stepStatuses.length > 0 && stepStatuses.every((st) => st === "ok");

  const lastRationale = [...phase.stepIds]
    .reverse()
    .map((id) => nodeStates[id]?.rationale)
    .find(Boolean);

  return {
    phaseCalls,
    maxReplan,
    isWaiting,
    isError,
    isRunning,
    isDone,
    lastRationale,
  };
}

/** Builds INPUT and RESULT JSON previews for the StepInspector panel. */
export function deriveStepPayloads(params: {
  selectedStepId: string | null;
  goal: string;
  parsedSpec: ParsedSpec | null;
  activeGate: ApprovalGateData | null;
  inspectedToolCall?: ToolCallEntry;
  inspectedRuntime?: NodeRuntimeState | null;
}): { inputPayload: unknown; resultPayload: unknown } {
  const {
    selectedStepId,
    goal,
    parsedSpec,
    activeGate,
    inspectedToolCall,
    inspectedRuntime,
  } = params;

  if (!selectedStepId) {
    return { inputPayload: {}, resultPayload: {} };
  }

  let inputPayload: unknown = parsedSpec ?? {};
  if (selectedStepId === "parse_goal") {
    inputPayload = { goal };
  } else if (inspectedToolCall) {
    inputPayload =
      Object.keys(inspectedToolCall.arguments).length > 0
        ? inspectedToolCall.arguments
        : parsedSpec ?? {};
  } else if (selectedStepId === "approval_gate" && activeGate) {
    inputPayload = {
      gate_id: activeGate.gate_id,
      revision: activeGate.revision,
      selected_plan_id: activeGate.selected_plan_id,
    };
  }

  let resultPayload: unknown = { status: inspectedRuntime?.status ?? "idle" };
  if (selectedStepId === "parse_goal") {
    resultPayload = parsedSpec ?? { status: "pending" };
  } else if (inspectedToolCall) {
    resultPayload = inspectedToolCall.preview ?? {
      status: inspectedToolCall.status === "ok" ? "OPTIMAL" : "RUNNING",
      summary: inspectedToolCall.summary ?? "In progress",
      duration_ms: inspectedToolCall.durationMs ?? null,
    };
  } else if (selectedStepId === "approval_gate" && activeGate) {
    resultPayload = {
      status: "pending_human_approval",
      total: activeGate.total,
      payload_hash: activeGate.payload_hash,
    };
  }

  return { inputPayload, resultPayload };
}
