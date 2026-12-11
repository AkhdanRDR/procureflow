"use client";

import { Loader2 } from "lucide-react";

interface RunErrorCardProps {
  message: string;
  onRetry: () => void;
}

export function RunErrorCard({ message, onRetry }: RunErrorCardProps) {
  return (
    <div className="rounded-[18px] border border-rose-300 bg-white p-6">
      <h2 className="text-[18px] font-bold text-rose-900">
        Something went wrong
      </h2>
      <p className="mt-1 text-[14px] text-rose-800">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 min-h-[44px] rounded-xl bg-[#1D6B57] px-5 py-2 text-[14px] font-semibold text-white"
      >
        Retry
      </button>
    </div>
  );
}

interface PreparingPlanCardProps {
  changesRequestedNote: string | null;
  hasReplanInfo: boolean;
}

export function PreparingPlanCard({
  changesRequestedNote,
  hasReplanInfo,
}: PreparingPlanCardProps) {
  const isUpdating = Boolean(changesRequestedNote || hasReplanInfo);

  return (
    <div className="rounded-[18px] border border-[#E2DDD2] bg-white p-6">
      <div className="flex items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin text-[#1D6B57]" />
        <h2 className="text-[18px] font-bold text-[#181C1B]">
          {isUpdating
            ? "Updating your purchase options..."
            : "Preparing your purchase request..."}
        </h2>
      </div>
      <p className="mt-2 text-[14px] text-[#5C625F]">
        {changesRequestedNote
          ? `Changes requested: "${changesRequestedNote}". Checking supplier lead times and recalculating totals.`
          : "Collecting supplier quotes, checking stock levels, and preparing three purchase options for your review."}
      </p>
    </div>
  );
}
