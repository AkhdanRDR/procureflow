"use client";

import { ParsedSpec, RunLifecycleStatus } from "@/lib/transport";
import { REQUEST_STATUS_PILL } from "@/lib/mission-control/constants";
import { formatIdr } from "@/lib/mission-control/formatters";

interface RequestSummaryCardProps {
  goal: string;
  parsedSpec: ParsedSpec | null;
  runStatus: RunLifecycleStatus;
}

const DEFAULT_GOAL =
  "Restock for next week's orders, budget Rp 50M, prefer suppliers with under 3-day lead time";

export function RequestSummaryCard({
  goal,
  parsedSpec,
  runStatus,
}: RequestSummaryCardProps) {
  const statusPill = REQUEST_STATUS_PILL[runStatus];

  return (
    <section className="rounded-[18px] border border-[#E2DDD2] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[#6E7471]">
            YOUR REQUEST
          </div>
          <h1 className="mt-1 text-[22px] font-bold leading-snug tracking-tight text-[#181C1B] sm:text-[24px]">
            {goal || DEFAULT_GOAL}
          </h1>
        </div>

        <span
          className={`inline-flex items-center rounded-full border px-3.5 py-1.5 text-[14px] font-semibold ${statusPill.className}`}
        >
          {statusPill.label}
        </span>
      </div>

      {parsedSpec && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-[#E2DDD2] bg-[#FAF8F3] px-3.5 py-1 text-[14px] font-medium tabular-nums text-[#2B302E]">
            Budget {formatIdr(parsedSpec.budget)}
          </span>
          <span className="rounded-full border border-[#E2DDD2] bg-[#FAF8F3] px-3.5 py-1 text-[14px] font-medium tabular-nums text-[#2B302E]">
            Delivery within {parsedSpec.max_lead_time_days}{" "}
            {parsedSpec.max_lead_time_days === 1 ? "day" : "days"}
          </span>
          <span className="rounded-full border border-[#E2DDD2] bg-[#FAF8F3] px-3.5 py-1 text-[14px] font-medium tabular-nums text-[#2B302E]">
            Up to {parsedSpec.max_suppliers} suppliers
          </span>
          {parsedSpec.preferences.map((pref) => (
            <span
              key={pref}
              className="rounded-full border border-[#E2DDD2] bg-[#FAF8F3] px-3.5 py-1 text-[14px] font-medium capitalize text-[#2B302E]"
            >
              Prefer {pref}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
