"use client";

import { ActorRole } from "@/lib/mission-control/constants";

interface StepInspectorProps {
  stepId: string;
  shortLabel: string;
  actor?: ActorRole;
  durationMs?: number;
  rationale?: string;
  inputPayload: unknown;
  resultPayload: unknown;
}

function getActorDescription(actor?: ActorRole): string {
  if (actor === "AI") return "run by AI language model";
  if (actor === "You") return "human approval gate";
  return "run by deterministic code, not by AI";
}

export function StepInspector({
  stepId,
  shortLabel,
  actor,
  durationMs,
  rationale,
  inputPayload,
  resultPayload,
}: StepInspectorProps) {
  return (
    <div className="rounded-xl border border-[#E6E2D8] bg-[#FAF9F6] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[15px] font-bold text-[#181C1B]">
            {shortLabel}
          </span>
          <span className="font-mono text-[13px] text-[#636966]">{stepId}</span>
        </div>
        <span className="text-[13px] text-[#5C625F]">
          {durationMs !== undefined ? `Done in ${durationMs} ms · ` : ""}
          {getActorDescription(actor)}
        </span>
      </div>

      {rationale && (
        <p className="mt-1.5 text-[14px] text-[#353A38]">{rationale}</p>
      )}

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7471]">
            INPUT
          </div>
          <pre className="mt-1 max-h-32 overflow-auto rounded-lg border border-[#E6E2D8] bg-white p-2.5 font-mono text-[12px] text-[#2B302E]">
            {JSON.stringify(inputPayload, null, 2)}
          </pre>
        </div>

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7471]">
            RESULT
          </div>
          <pre className="mt-1 max-h-32 overflow-auto rounded-lg border border-[#E6E2D8] bg-white p-2.5 font-mono text-[12px] text-[#2B302E]">
            {JSON.stringify(resultPayload, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
}
