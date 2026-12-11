"use client";

import { Handle, Node, NodeProps, Position } from "@xyflow/react";
import { Check, Clock, Loader2, X } from "lucide-react";
import { NodeKind } from "@/lib/transport";
import { StepStatus } from "@/store/use-run-store";
import { ACTOR_BADGE_STYLES, ActorRole } from "@/lib/mission-control/constants";
import { formatDuration } from "@/lib/mission-control/formatters";

export type { ActorRole };

export interface PlanNodeData extends Record<string, unknown> {
  stepId: string;
  label: string;
  shortLabel: string;
  kind: NodeKind;
  actor: ActorRole;
  tool: string | null;
  status: StepStatus;
  durationMs?: number;
  rationale?: string;
  rejectionComment?: string;
  replanCount: number;
  isSelected?: boolean;
}

export type PlanFlowNode = Node<PlanNodeData, "planNode">;

export function PlanNode({ data }: NodeProps<PlanFlowNode>) {
  const isWaiting = data.status === "awaiting_you";
  const isRunning = data.status === "running";
  const isDone = data.status === "ok";
  const isRejected = data.status === "rejected" || data.status === "error";

  let cardSurface = "border-[#E3DFD5] bg-white text-[#1B1F1E]";
  if (isWaiting) {
    cardSurface =
      "border-[#D99B26] bg-[#FFF8E6] text-[#3B2800] ring-2 ring-[#F5C563]/60";
  } else if (isRunning) {
    cardSurface =
      "border-[#1D6B57] bg-[#F2F9F6] text-[#1B1F1E] ring-2 ring-[#1D6B57]/25";
  } else if (isRejected) {
    cardSurface =
      "border-rose-400 bg-rose-50 text-rose-950 ring-2 ring-rose-200";
  } else if (data.isSelected) {
    cardSurface =
      "border-[#1D6B57] bg-[#EDF7F3] text-[#1B1F1E] ring-2 ring-[#1D6B57]/30";
  }

  return (
    <div
      className={`w-[156px] cursor-pointer rounded-xl border px-3 py-2.5 shadow-2xs transition-all hover:border-[#1D6B57] ${cardSurface}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-1.5 !w-1.5 !border-[#BDB7AA] !bg-white"
      />

      <div className="flex items-center justify-between gap-1.5">
        <span
          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
            ACTOR_BADGE_STYLES[data.actor]
          }`}
        >
          {data.actor}
        </span>

        <div className="flex items-center gap-1">
          {data.replanCount > 0 && (
            <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-semibold text-amber-900">
              v{data.replanCount + 1}
            </span>
          )}
          {isDone && (
            <Check className="h-3.5 w-3.5 text-[#1D6B57]" strokeWidth={2.5} />
          )}
          {isRunning && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D6B57]" />
          )}
          {isWaiting && <Clock className="h-3.5 w-3.5 text-[#9C6500]" />}
          {isRejected && <X className="h-3.5 w-3.5 text-rose-600" />}
        </div>
      </div>

      <div className="mt-2 text-[14px] font-semibold leading-snug text-[#181C1B]">
        {data.shortLabel}
      </div>

      <div className="mt-1 text-[12px] tabular-nums text-[#636966]">
        {isWaiting ? (
          <span className="font-medium text-[#9C6500]">Waiting for you</span>
        ) : isRunning ? (
          <span className="font-medium text-[#1D6B57]">Running...</span>
        ) : data.durationMs !== undefined ? (
          formatDuration(data.durationMs)
        ) : (
          <span className="text-[#9AA09D]">Pending</span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-1.5 !w-1.5 !border-[#BDB7AA] !bg-white"
      />
    </div>
  );
}
