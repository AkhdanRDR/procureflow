"use client";

import { useRunStore } from "@/store/use-run-store";
import { FRIENDLY_ACTION_NAMES } from "@/lib/mission-control/constants";
import { formatDuration, formatTime } from "@/lib/mission-control/formatters";

export interface ToolCallLogProps {
  selectedStepId?: string | null;
  onSelectStep?: (stepId: string | null) => void;
}

export function ToolCallLog({
  selectedStepId,
  onSelectStep,
}: ToolCallLogProps) {
  const toolCalls = useRunStore((s) => s.toolCalls);
  const activeGate = useRunStore((s) => s.activeGate);
  const nodeStates = useRunStore((s) => s.nodeStates);

  const parseGoalState = nodeStates["parse_goal"];
  const totalMs =
    (parseGoalState?.durationMs ?? 0) +
    toolCalls.reduce((acc, c) => acc + (c.durationMs ?? 0), 0);

  const totalActionsCount =
    (parseGoalState && parseGoalState.status !== "idle" ? 1 : 0) +
    toolCalls.length;

  return (
    <div className="flex h-full flex-col rounded-xl border border-[#E6E2D8] bg-[#FAF9F6]">
      <div className="flex items-center justify-between border-b border-[#E6E2D8] px-4 py-3">
        <h3 className="text-[15px] font-semibold text-[#181C1B]">Action log</h3>
        <span className="text-[13px] tabular-nums text-[#636966]">
          {totalActionsCount} {totalActionsCount === 1 ? "action" : "actions"} ·{" "}
          {(totalMs / 1000).toFixed(1)} s
        </span>
      </div>

      <div className="flex-1 divide-y divide-[#ECE8DF] overflow-y-auto px-3 py-1">
        {parseGoalState && parseGoalState.status !== "idle" && (
          <button
            type="button"
            onClick={() => onSelectStep?.("parse_goal")}
            className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-2.5 text-left transition-colors ${
              selectedStepId === "parse_goal"
                ? "bg-[#E8F3EE]"
                : "hover:bg-[#F2EFE8]"
            }`}
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 font-mono text-[12px] tabular-nums text-[#848A87]">
                09:00:00
              </span>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#181C1B]">
                  Understood request
                </div>
                <p className="mt-0.5 line-clamp-2 text-[13px] text-[#5C625F]">
                  {parseGoalState.rationale ??
                    "Budget, delivery window and supplier limit set"}
                </p>
              </div>
            </div>
            <span className="shrink-0 text-[12px] tabular-nums text-[#636966]">
              {formatDuration(parseGoalState.durationMs, "…")}
            </span>
          </button>
        )}

        {toolCalls.map((call) => {
          const isSelected =
            selectedStepId && call.stepId && selectedStepId === call.stepId;
          const label =
            FRIENDLY_ACTION_NAMES[call.tool] ??
            call.tool.replace(/[_-]+/g, " ");

          return (
            <button
              key={call.callId}
              type="button"
              onClick={() => onSelectStep?.(call.stepId)}
              className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-2.5 text-left transition-colors ${
                isSelected ? "bg-[#E8F3EE]" : "hover:bg-[#F2EFE8]"
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[12px] tabular-nums text-[#848A87]">
                  {formatTime(call.startedAt)}
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-[#181C1B]">
                    {label}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[13px] text-[#5C625F]">
                    {call.summary ?? "Running..."}
                  </p>
                </div>
              </div>

              <span className="shrink-0 text-[12px] tabular-nums text-[#636966]">
                {formatDuration(call.durationMs, "…")}
              </span>
            </button>
          );
        })}

        {activeGate && (
          <button
            type="button"
            onClick={() => onSelectStep?.("approval_gate")}
            className="my-1.5 flex w-full items-start justify-between gap-2 rounded-lg border border-[#F2D58F] bg-[#FFF4D6] px-2.5 py-2.5 text-left"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 font-mono text-[12px] tabular-nums text-[#9C6500]">
                now
              </span>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#5C3D00]">
                  Waiting for you
                </div>
                <p className="mt-0.5 text-[13px] text-[#7A5200]">
                  Nothing is ordered until you approve
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded bg-[#F5D684] px-1.5 py-0.5 text-[11px] font-semibold text-[#5C3D00]">
              live
            </span>
          </button>
        )}

        {totalActionsCount === 0 && !activeGate && (
          <div className="py-10 text-center text-[13px] text-[#7A807D]">
            Waiting for run activity...
          </div>
        )}
      </div>
    </div>
  );
}
