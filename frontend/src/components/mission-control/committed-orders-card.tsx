"use client";

import { FileCheck2 } from "lucide-react";
import { CommittedPO, EventDataMap } from "@/lib/transport";
import { formatIdr } from "@/lib/mission-control/formatters";

interface CommittedOrdersCardProps {
  committedPOs: CommittedPO[];
  runSummary: EventDataMap["run_completed"]["summary"] | null;
}

export function CommittedOrdersCard({
  committedPOs,
  runSummary,
}: CommittedOrdersCardProps) {
  return (
    <div className="space-y-4 rounded-[18px] border border-[#E2DDD2] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[20px] font-bold text-[#181C1B]">
          Purchase orders placed
        </h2>
        <span className="rounded-full bg-[#E6F4EF] px-3 py-1 text-[13px] font-semibold text-[#1D6B57]">
          Verified &amp; sent
        </span>
      </div>

      <div className="space-y-3">
        {committedPOs.map((po) => (
          <div
            key={po.po_id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E2DDD2] bg-[#FAF9F6] p-4"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E6F4EF] text-[#1D6B57]">
                <FileCheck2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[15px] font-bold text-[#181C1B]">
                  {po.supplier_name}
                </div>
                <div className="text-[13px] text-[#5C625F]">
                  {po.po_number} · Status:{" "}
                  <span className="font-semibold capitalize text-[#1D6B57]">
                    {po.status}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-[17px] font-bold tabular-nums text-[#181C1B]">
              {formatIdr(po.total)}
            </div>
          </div>
        ))}
      </div>

      {runSummary && (
        <div className="rounded-[14px] border border-[#C5E5DA] bg-[#F2F9F6] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[15px] font-bold tabular-nums text-[#181C1B]">
            <span>Total spent: {formatIdr(runSummary.total_spend)}</span>
            <span className="text-[#1D6B57]">
              Saved {formatIdr(runSummary.savings_vs_baseline)} vs baseline
            </span>
          </div>
          <p className="mt-1.5 text-[14px] text-[#353A38]">
            {runSummary.narrative}
          </p>
        </div>
      )}
    </div>
  );
}
