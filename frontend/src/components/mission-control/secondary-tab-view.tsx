"use client";

import { TopNavTab } from "@/lib/mission-control/constants";

interface SecondaryTabViewProps {
  activeTab: Exclude<TopNavTab, "Purchasing">;
  committedCount: number;
  onBackToPurchasing: () => void;
}

export function SecondaryTabView({
  activeTab,
  committedCount,
  onBackToPurchasing,
}: SecondaryTabViewProps) {
  return (
    <section className="rounded-[18px] border border-[#E2DDD2] bg-white p-6">
      <h1 className="text-[20px] font-bold text-[#181C1B]">{activeTab}</h1>
      <p className="mt-1 text-[14px] text-[#5C625F]">
        {activeTab === "Orders" && committedCount > 0
          ? `${committedCount} purchase orders placed in this workspace.`
          : `Demo workspace ${activeTab.toLowerCase()} records will sync here once connected to the live workspace API.`}
      </p>
      <button
        type="button"
        onClick={onBackToPurchasing}
        className="mt-4 min-h-[44px] rounded-xl bg-[#1D6B57] px-4 py-2 text-[14px] font-semibold text-white"
      >
        Back to Purchasing
      </button>
    </section>
  );
}
