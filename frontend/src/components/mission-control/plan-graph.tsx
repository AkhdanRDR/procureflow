"use client";

import { useMemo, useState } from "react";
import {
  Controls,
  Edge,
  MarkerType,
  NodeMouseHandler,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Check, Copy, Lock } from "lucide-react";
import { useRunStore } from "@/store/use-run-store";
import {
  ACTOR_BADGE_STYLES,
  ActorRole,
  NODE_LAYOUT_META,
  STAGE_COLUMNS,
} from "@/lib/mission-control/constants";
import { formatFingerprint } from "@/lib/mission-control/formatters";
import { deriveStepPayloads } from "@/lib/mission-control/gate-logic";
import { PlanFlowNode, PlanNode } from "./plan-node";
import { StepInspector } from "./step-inspector";
import { ToolCallLog } from "./tool-call-log";

const nodeTypes = {
  planNode: PlanNode,
};

const LEGEND_ACTORS: readonly ActorRole[] = ["AI", "Code", "Supplier", "You"];

export interface PlanGraphProps {
  onHide?: () => void;
  fingerprintOverride?: string;
}

export function PlanGraph({ onHide, fingerprintOverride }: PlanGraphProps) {
  const rawNodes = useRunStore((s) => s.nodes);
  const rawEdges = useRunStore((s) => s.edges);
  const nodeStates = useRunStore((s) => s.nodeStates);
  const toolCalls = useRunStore((s) => s.toolCalls);
  const parsedSpec = useRunStore((s) => s.parsedSpec);
  const activeGate = useRunStore((s) => s.activeGate);
  const goal = useRunStore((s) => s.goal);

  const [selectedStepId, setSelectedStepId] = useState<string | null>(
    "optimize"
  );
  const [copied, setCopied] = useState(false);

  const flowNodes: PlanFlowNode[] = useMemo(() => {
    const colWidth = 178;
    const rowHeight = 112;

    return rawNodes.map((n, idx) => {
      const meta = NODE_LAYOUT_META[n.id] ?? {
        col: Math.min(5, Math.floor(idx / 2)),
        row: idx % 2,
        shortLabel: n.label,
        actor: n.kind === "llm" ? "AI" : n.kind === "gate" ? "You" : "Code",
      };
      const runtime = nodeStates[n.id] ?? { status: "idle", replanCount: 0 };

      return {
        id: n.id,
        type: "planNode",
        position: { x: meta.col * colWidth + 12, y: meta.row * rowHeight + 12 },
        data: {
          stepId: n.id,
          label: n.label,
          shortLabel: meta.shortLabel,
          kind: n.kind,
          actor: meta.actor,
          tool: n.tool,
          status: runtime.status,
          durationMs: runtime.durationMs,
          rationale: runtime.rationale,
          rejectionComment: runtime.rejectionComment,
          replanCount: runtime.replanCount,
          isSelected: selectedStepId === n.id,
        },
      };
    });
  }, [rawNodes, nodeStates, selectedStepId]);

  const flowEdges: Edge[] = useMemo(() => {
    return rawEdges.map((e) => {
      const sourceStatus = nodeStates[e.from]?.status ?? "idle";
      const targetStatus = nodeStates[e.to]?.status ?? "idle";

      const isAwaiting = targetStatus === "awaiting_you";
      const isRunning = targetStatus === "running";
      const isDone = sourceStatus === "ok" && targetStatus !== "idle";

      const strokeColor = isAwaiting
        ? "#D99B26"
        : isRunning || isDone
          ? "#1D6B57"
          : "#CFCBC0";

      return {
        id: `${e.from}->${e.to}`,
        source: e.from,
        target: e.to,
        type: "smoothstep",
        animated: isRunning || isAwaiting,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: strokeColor,
        },
        style: {
          strokeWidth: isRunning || isAwaiting ? 2 : 1.5,
          stroke: strokeColor,
        },
      };
    });
  }, [rawEdges, nodeStates]);

  const handleNodeClick: NodeMouseHandler<PlanFlowNode> = (_evt, node) => {
    setSelectedStepId(node.id);
  };

  const inspectedMeta = selectedStepId
    ? NODE_LAYOUT_META[selectedStepId]
    : null;
  const inspectedRuntime = selectedStepId ? nodeStates[selectedStepId] : null;
  const inspectedToolCall = selectedStepId
    ? [...toolCalls].reverse().find((c) => c.stepId === selectedStepId)
    : undefined;

  const { inputPayload, resultPayload } = useMemo(
    () =>
      deriveStepPayloads({
        selectedStepId,
        goal,
        parsedSpec,
        activeGate,
        inspectedToolCall,
        inspectedRuntime,
      }),
    [
      selectedStepId,
      goal,
      parsedSpec,
      activeGate,
      inspectedToolCall,
      inspectedRuntime,
    ]
  );

  const fingerprint = fingerprintOverride ?? activeGate?.payload_hash;

  const handleCopyLog = async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify({ goal, parsedSpec, toolCalls }, null, 2)
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted browsers
    }
  };

  return (
    <section
      aria-label="How it works"
      className="rounded-[18px] border border-[#E2DDD2] bg-white p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[20px] font-bold tracking-tight text-[#181C1B]">
            How it works
          </h2>
          <p className="mt-0.5 text-[14px] text-[#5C625F]">
            Everything your assistant did, step by step. Prices, totals and the
            approval lock come from code, not from AI guesses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-[#5C625F]">
            Who acts:
          </span>
          {LEGEND_ACTORS.map((actor) => (
            <span
              key={actor}
              className={`rounded-md border px-2 py-0.5 text-[12px] font-semibold ${ACTOR_BADGE_STYLES[actor]}`}
            >
              {actor}
            </span>
          ))}

          {onHide && (
            <button
              type="button"
              onClick={onHide}
              className="ml-2 min-h-[36px] rounded-lg border border-[#D8D3C8] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[#181C1B] hover:bg-[#F5F2EA]"
            >
              Hide
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="flex flex-col gap-3 xl:col-span-8">
          <div className="overflow-hidden rounded-xl border border-[#E6E2D8] bg-[#FAF9F6]">
            <div className="grid grid-cols-6 border-b border-[#ECE8DF] bg-[#F5F3EC] px-3 py-2 text-[11px] font-semibold tracking-wider text-[#6E7471]">
              {STAGE_COLUMNS.map((col) => (
                <div key={col} className="truncate px-1">
                  {col}
                </div>
              ))}
            </div>

            <div className="h-[345px] w-full">
              {rawNodes.length === 0 ? (
                <div className="flex h-full items-center justify-center text-[14px] text-[#636966]">
                  Waiting for workflow graph...
                </div>
              ) : (
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={nodeTypes}
                  onNodeClick={handleNodeClick}
                  fitView
                  fitViewOptions={{ padding: 0.12 }}
                  proOptions={{ hideAttribution: true }}
                >
                  <Controls className="!border-[#DDD8CC] !bg-white !text-[#181C1B] !shadow-2xs [&>button]:!border-[#ECE8DF] [&>button]:!bg-white hover:[&>button]:!bg-[#F5F2EA]" />
                </ReactFlow>
              )}
            </div>
          </div>

          {selectedStepId && (
            <StepInspector
              stepId={selectedStepId}
              shortLabel={inspectedMeta?.shortLabel ?? selectedStepId}
              actor={inspectedMeta?.actor}
              durationMs={inspectedRuntime?.durationMs}
              rationale={inspectedRuntime?.rationale}
              inputPayload={inputPayload}
              resultPayload={resultPayload}
            />
          )}
        </div>

        <div className="h-[515px] xl:col-span-4">
          <ToolCallLog
            selectedStepId={selectedStepId}
            onSelectStep={setSelectedStepId}
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE8DF] pt-3 text-[13px] text-[#4E5451]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-4 w-4 text-[#1D6B57]" />
            <span>
              <strong className="font-semibold text-[#181C1B]">
                Approval lock on.
              </strong>{" "}
              The assistant cannot place orders without your approval.
            </span>
          </span>

          <span>
            Plan fingerprint{" "}
            <code className="font-mono text-[#181C1B]">
              {formatFingerprint(fingerprint)}
            </code>{" "}
            · matches what you see
          </span>

          <span>Audit log: {toolCalls.length + 1} entries</span>
        </div>

        <button
          type="button"
          onClick={handleCopyLog}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8D3C8] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#181C1B] hover:bg-[#F5F2EA]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#1D6B57]" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" /> Copy run log
            </>
          )}
        </button>
      </div>
    </section>
  );
}
