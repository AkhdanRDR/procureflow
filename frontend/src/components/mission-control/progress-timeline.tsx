"use client";

import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  XCircle,
} from "lucide-react";
import { RunLifecycleStatus } from "@/lib/transport";
import { NodeRuntimeState, ToolCallEntry } from "@/store/use-run-store";
import { FRIENDLY_ACTION_NAMES, PHASES } from "@/lib/mission-control/constants";
import { derivePhaseState } from "@/lib/mission-control/gate-logic";

interface ProgressTimelineProps {
  hasActiveGate: boolean;
  runStatus: RunLifecycleStatus;
  nodeStates: Record<string, NodeRuntimeState>;
  toolCalls: ToolCallEntry[];
  replanReason?: string;
}

export function ProgressTimeline({
  hasActiveGate,
  runStatus,
  nodeStates,
  toolCalls,
  replanReason,
}: ProgressTimelineProps) {
  const [expandedPhases, setExpandedPhases] = useState<Record<number, boolean>>(
    {}
  );

  const togglePhase = (phaseNumber: number) => {
    setExpandedPhases((prev) => ({
      ...prev,
      [phaseNumber]: !prev[phaseNumber],
    }));
  };

  return (
    <section aria-label="Progress">
      <div className="mb-3">
        <h2 className="text-[18px] font-bold text-[#181C1B]">Progress</h2>
        <p className="text-[14px] text-[#5C625F]">
          {hasActiveGate
            ? `Your assistant took ${toolCalls.length} actions. Now it's your turn.`
            : runStatus === "completed"
              ? "All steps completed and purchase orders placed."
              : "Checking stock, prices and supplier rules."}
        </p>
      </div>

      <div className="space-y-2.5">
        {PHASES.map((phase) => {
          const {
            phaseCalls,
            maxReplan,
            isWaiting,
            isError,
            isRunning,
            isDone,
            lastRationale,
          } = derivePhaseState(phase, nodeStates, toolCalls);

          const isExpanded = Boolean(expandedPhases[phase.number]);

          let cardStyle =
            "border-dashed border-[#D6D1C5] bg-[#FAF8F3]/70 text-[#6E7471]";
          if (isWaiting) {
            cardStyle =
              "border-solid border-[#E2B95B] bg-[#FFF3D4] text-[#3B2800]";
          } else if (isError) {
            cardStyle = "border-solid border-rose-300 bg-rose-50 text-rose-950";
          } else if (isRunning) {
            cardStyle =
              "border-solid border-[#1D6B57]/50 bg-white text-[#181C1B]";
          } else if (isDone) {
            cardStyle = "border-solid border-[#E2DDD2] bg-white text-[#181C1B]";
          }

          return (
            <div
              key={phase.number}
              className={`rounded-[16px] border p-4 transition-colors ${cardStyle}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {isDone ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#E6F4EF] text-[#1D6B57]">
                        <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                      </span>
                    ) : isWaiting ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#F7DF9B] text-[#8A5A00]">
                        <Clock className="h-3.5 w-3.5" />
                      </span>
                    ) : isRunning ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#E6F4EF] text-[#1D6B57]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      </span>
                    ) : isError ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-200 text-rose-800">
                        <XCircle className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#EAE6DC] text-[12px] font-semibold text-[#6E7471]">
                        {phase.number}
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold leading-snug">
                        {phase.title}
                      </span>
                      {maxReplan > 0 && (
                        <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                          Revision {maxReplan + 1}
                        </span>
                      )}
                    </div>

                    <p className="mt-0.5 text-[14px] leading-snug text-[#5C625F]">
                      {isWaiting
                        ? "Review the purchase request on the right"
                        : isDone
                          ? lastRationale ?? phase.defaultDoneText
                          : phase.idleText}
                    </p>

                    {phase.number === 4 && replanReason && (
                      <p className="mt-1.5 text-[13px] font-medium text-[#1D6B57]">
                        Updated: {replanReason}
                      </p>
                    )}
                  </div>
                </div>

                {phaseCalls.length > 0 && (
                  <button
                    type="button"
                    onClick={() => togglePhase(phase.number)}
                    aria-expanded={isExpanded}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-[#E2DDD2] bg-[#FAF8F3] px-3 py-1 text-[13px] font-medium text-[#3B403E] hover:bg-[#EFECE3]"
                  >
                    <span>
                      {phaseCalls.length}{" "}
                      {phaseCalls.length === 1 ? "action" : "actions"}
                    </span>
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>

              {isExpanded && phaseCalls.length > 0 && (
                <div className="mt-3 space-y-2 border-t border-[#ECE8DF] pt-2.5 pl-9">
                  {phaseCalls.map((call) => (
                    <div
                      key={call.callId}
                      className="rounded-lg bg-[#FAF8F3] px-3 py-2 text-[13px]"
                    >
                      <div className="flex items-center justify-between font-semibold text-[#181C1B]">
                        <span>
                          {FRIENDLY_ACTION_NAMES[call.tool] ?? call.tool}
                        </span>
                        {call.durationMs !== undefined && (
                          <span className="tabular-nums text-[#6E7471]">
                            {call.durationMs} ms
                          </span>
                        )}
                      </div>
                      {call.summary && (
                        <p className="mt-0.5 text-[#5C625F]">{call.summary}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
