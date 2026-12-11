import { create } from "zustand";
import {
  CommittedPO,
  EventDataMap,
  ParsedSpec,
  PlanGraphEdge,
  PlanGraphNode,
  RunEvent,
  RunLifecycleStatus,
  TransportStatus,
} from "@/lib/transport";

/** Execution status of an individual node in the plan DAG. */
export type StepStatus =
  | "idle"
  | "running"
  | "awaiting_you"
  | "ok"
  | "rejected"
  | "error";

/** Per-node runtime metadata tracked across steps and replans. */
export interface NodeRuntimeState {
  status: StepStatus;
  durationMs?: number;
  rationale?: string;
  rejectionComment?: string;
  replanCount: number;
}

/** Correlated tool invocation + result record for the tool call log. */
export interface ToolCallEntry {
  callId: string;
  stepId: string | null;
  tool: string;
  arguments: Record<string, unknown>;
  startedAt: string;
  status: "running" | "ok" | "error";
  durationMs?: number;
  summary?: string;
  preview?: Record<string, unknown> | null;
  error?: string | null;
}

/** Pure data slice of the run store (separated from Zustand actions for testing). */
export interface RunDataState {
  transportStatus: TransportStatus;
  runStatus: RunLifecycleStatus;
  lastSeq: number;
  goal: string;
  parsedSpec: ParsedSpec | null;
  nodes: PlanGraphNode[];
  edges: PlanGraphEdge[];
  nodeStates: Record<string, NodeRuntimeState>;
  toolCalls: ToolCallEntry[];
  activeGate: EventDataMap["approval_required"] | null;
  replanInfo: {
    reason: string;
    deltas: Record<string, { from: unknown; to: unknown }>;
  } | null;
  committedPOs: CommittedPO[];
  runSummary: EventDataMap["run_completed"]["summary"] | null;
  runFailure: EventDataMap["run_failed"] | null;
}

interface RunState extends RunDataState {
  setTransportStatus: (status: TransportStatus) => void;
  resetRun: () => void;
  applyEvent: (event: RunEvent) => void;
}

const DEFAULT_GATE_STEP_ID = "approval_gate";

/** Creates a fresh initial state snapshot so resets never share mutable references. */
export function createInitialRunState(): RunDataState {
  return {
    transportStatus: "idle",
    runStatus: "queued",
    lastSeq: 0,
    goal: "",
    parsedSpec: null,
    nodes: [],
    edges: [],
    nodeStates: {},
    toolCalls: [],
    activeGate: null,
    replanInfo: null,
    committedPOs: [],
    runSummary: null,
    runFailure: null,
  };
}

function getOrInitNodeState(
  nodeStates: Record<string, NodeRuntimeState>,
  stepId: string
): NodeRuntimeState {
  return nodeStates[stepId] ?? { status: "idle", replanCount: 0 };
}

function applyConstraintDeltas(
  spec: ParsedSpec | null,
  deltas: Record<string, { from: unknown; to: unknown }>
): ParsedSpec | null {
  if (!spec) return null;

  const next = { ...spec };
  if (typeof deltas.budget?.to === "number") {
    next.budget = deltas.budget.to;
  }
  if (typeof deltas.max_lead_time_days?.to === "number") {
    next.max_lead_time_days = deltas.max_lead_time_days.to;
  }
  if (typeof deltas.max_suppliers?.to === "number") {
    next.max_suppliers = deltas.max_suppliers.to;
  }
  if (Array.isArray(deltas.preferences?.to)) {
    next.preferences = deltas.preferences.to.filter(
      (item): item is string => typeof item === "string"
    );
  }
  return next;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled run event: ${JSON.stringify(value)}`);
}

/**
 * Pure event reducer for `useRunStore`.
 * Enforces monotonic `seq` ordering so duplicate or out-of-order events are ignored.
 */
export function applyRunEvent(state: RunDataState, event: RunEvent): RunDataState {
  if (event.seq <= state.lastSeq) return state;

  const base: RunDataState = { ...state, lastSeq: event.seq };

  switch (event.type) {
    case "run_started": {
      const nodeStates: Record<string, NodeRuntimeState> = {};
      for (const node of event.data.plan_graph.nodes) {
        nodeStates[node.id] = { status: "idle", replanCount: 0 };
      }

      // Reset run-scoped fields while preserving `transportStatus` in case a new run
      // begins on an already-connected transport without an explicit `resetRun()`.
      return {
        ...createInitialRunState(),
        transportStatus: state.transportStatus,
        lastSeq: event.seq,
        runStatus: "running",
        goal: event.data.goal,
        parsedSpec: event.data.parsed_spec,
        nodes: event.data.plan_graph.nodes,
        edges: event.data.plan_graph.edges,
        nodeStates,
      };
    }

    case "step_started": {
      if (!event.step_id) return base;
      const prev = getOrInitNodeState(state.nodeStates, event.step_id);
      const isGate = event.data.kind === "gate";

      return {
        ...base,
        runStatus: isGate ? "awaiting_approval" : state.runStatus,
        nodeStates: {
          ...state.nodeStates,
          [event.step_id]: {
            ...prev,
            status: isGate ? "awaiting_you" : "running",
            rejectionComment: undefined,
          },
        },
      };
    }

    case "step_finished": {
      if (!event.step_id) return base;
      const prev = getOrInitNodeState(state.nodeStates, event.step_id);

      return {
        ...base,
        nodeStates: {
          ...state.nodeStates,
          [event.step_id]: {
            ...prev,
            status: event.data.status === "ok" ? "ok" : "error",
            durationMs: event.data.duration_ms,
            rationale: event.data.rationale,
          },
        },
      };
    }

    case "tool_called": {
      const entry: ToolCallEntry = {
        callId: event.data.call_id,
        stepId: event.step_id,
        tool: event.data.tool,
        arguments: event.data.arguments,
        startedAt: event.ts,
        status: "running",
      };
      return {
        ...base,
        toolCalls: [...state.toolCalls, entry],
      };
    }

    case "tool_result": {
      return {
        ...base,
        toolCalls: state.toolCalls.map((item) =>
          item.callId === event.data.call_id
            ? {
                ...item,
                status: event.data.ok ? ("ok" as const) : ("error" as const),
                durationMs: event.data.duration_ms,
                summary: event.data.summary,
                preview: event.data.preview,
                error: event.data.error,
              }
            : item
        ),
      };
    }

    case "approval_required": {
      const stepId = event.step_id;
      return {
        ...base,
        runStatus: "awaiting_approval",
        activeGate: event.data,
        nodeStates: stepId
          ? {
              ...state.nodeStates,
              [stepId]: {
                ...getOrInitNodeState(state.nodeStates, stepId),
                status: "awaiting_you",
              },
            }
          : state.nodeStates,
      };
    }

    case "gate_edited": {
      if (!state.activeGate) return base;
      return {
        ...base,
        activeGate: {
          ...state.activeGate,
          revision: event.data.revision,
          payload_hash: event.data.payload_hash,
          total: event.data.total,
          flags: event.data.flags,
        },
      };
    }

    case "rejected": {
      const targetStep = event.step_id ?? DEFAULT_GATE_STEP_ID;
      const prev = getOrInitNodeState(state.nodeStates, targetStep);

      return {
        ...base,
        runStatus: "running",
        activeGate: null,
        nodeStates: {
          ...state.nodeStates,
          [targetStep]: {
            ...prev,
            status: "rejected",
            rejectionComment: event.data.comment,
          },
        },
      };
    }

    case "replanned": {
      const nextNodeStates = { ...state.nodeStates };
      for (const nodeId of event.data.reset_nodes) {
        const prev = nextNodeStates[nodeId];
        nextNodeStates[nodeId] = {
          status: "idle",
          replanCount: (prev?.replanCount ?? 0) + 1,
        };
      }

      return {
        ...base,
        runStatus: "running",
        parsedSpec: applyConstraintDeltas(
          state.parsedSpec,
          event.data.constraint_deltas
        ),
        nodeStates: nextNodeStates,
        replanInfo: {
          reason: event.data.reason,
          deltas: event.data.constraint_deltas,
        },
      };
    }

    case "approved": {
      const targetStep = event.step_id ?? DEFAULT_GATE_STEP_ID;
      const prev = getOrInitNodeState(state.nodeStates, targetStep);

      return {
        ...base,
        runStatus: "committing",
        activeGate: null,
        nodeStates: {
          ...state.nodeStates,
          [targetStep]: {
            ...prev,
            status: "ok",
          },
        },
      };
    }

    case "committed": {
      return {
        ...base,
        committedPOs: event.data.purchase_orders,
      };
    }

    case "run_completed": {
      return {
        ...base,
        runStatus: "completed",
        runSummary: event.data.summary,
      };
    }

    case "run_failed": {
      const failedStepId = event.data.failed_step_id;
      return {
        ...base,
        runStatus: "failed",
        runFailure: event.data,
        nodeStates: failedStepId
          ? {
              ...state.nodeStates,
              [failedStepId]: {
                ...getOrInitNodeState(state.nodeStates, failedStepId),
                status: "error",
              },
            }
          : state.nodeStates,
      };
    }

    default:
      return assertNever(event);
  }
}

/**
 * Zustand store holding the live state of the active procurement run
 * (plan DAG, tool call log, approval gate, replans, and committed POs).
 */
export const useRunStore = create<RunState>((set) => ({
  ...createInitialRunState(),

  setTransportStatus: (transportStatus) => set({ transportStatus }),

  resetRun: () => set(createInitialRunState()),

  applyEvent: (event) => set((state) => applyRunEvent(state, event)),
}));
