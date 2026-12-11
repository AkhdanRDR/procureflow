"use client";

import { AlertTriangle } from "lucide-react";
import { PLAN_DISPLAY_NAMES, QUICK_CHANGE_CHIPS } from "@/lib/mission-control/constants";
import {
  formatFingerprint,
  formatIdr,
  formatItemDisplayName,
  formatNumber,
  formatShortMillions,
} from "@/lib/mission-control/formatters";
import { ApprovalGateData } from "@/lib/mission-control/gate-logic";
import { useApprovalGate } from "./hooks/use-approval-gate";

interface ApprovalGateCardProps {
  activeGate: ApprovalGateData;
  onResumeTransport: () => void;
  onChangesRequested: (note: string) => void;
  onFingerprintChange?: (fingerprint: string) => void;
}

export function ApprovalGateCard({
  activeGate,
  onResumeTransport,
  onChangesRequested,
  onFingerprintChange,
}: ApprovalGateCardProps) {
  const gate = useApprovalGate({
    activeGate,
    onResumeTransport,
    onChangesRequested,
    onFingerprintChange,
  });

  return (
    <div className="rounded-[18px] border border-[#E2DDD2] bg-white p-5 shadow-[0_10px_30px_rgba(24,28,27,0.06)] sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[20px] font-bold tracking-tight text-[#181C1B]">
          Purchase request ready for your approval
        </h2>
        <span className="text-[14px] text-[#636966]">
          Nothing is ordered until you approve
        </span>
      </div>

      {/* 3 Plan Options */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {activeGate.plans.map((plan) => {
          const isSelected = plan.plan_id === gate.activePlanId;
          return (
            <button
              key={plan.plan_id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => gate.selectPlan(plan.plan_id)}
              className={`min-h-[44px] rounded-[14px] border p-3.5 text-left transition-all ${
                isSelected
                  ? "border-2 border-[#1D6B57] bg-[#F3FAF7]"
                  : "border-[#E2DDD2] bg-[#FAF8F3]/60 hover:border-[#BDB7AA] hover:bg-white"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold text-[#181C1B]">
                  {PLAN_DISPLAY_NAMES[plan.plan_id] ?? plan.plan_id}
                </span>
                {isSelected && (
                  <span className="rounded-full bg-[#1D6B57] px-2 py-0.5 text-[11px] font-semibold text-white">
                    Selected
                  </span>
                )}
              </div>

              <div className="mt-1.5 text-[18px] font-bold tabular-nums text-[#181C1B]">
                {formatIdr(plan.total_cost)}
              </div>

              <div className="mt-1 text-[13px] tabular-nums text-[#5C625F]">
                {plan.lead_time_days}{" "}
                {plan.lead_time_days === 1 ? "day" : "days"} ·{" "}
                {plan.supplier_count}{" "}
                {plan.supplier_count === 1 ? "supplier" : "suppliers"}
              </div>

              <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-[#1D6B57]">
                Saves {formatShortMillions(plan.savings_vs_baseline)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Supplier Groups */}
      <div className="mt-5 space-y-3">
        {gate.supplierGroups.map((group) => (
          <div
            key={group.supplierId}
            className="rounded-[14px] border border-[#E6E2D8] bg-[#FAF9F6] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-bold text-[#181C1B]">
                  {group.supplierName}
                </span>
                {group.isNew && (
                  <span className="rounded-md border border-[#F3D899] bg-[#FFF3D4] px-2 py-0.5 text-[12px] font-semibold text-[#8A5A00]">
                    New supplier
                  </span>
                )}
                <span className="text-[14px] text-[#5C625F]">
                  · delivers in {group.leadTimeDays}{" "}
                  {group.leadTimeDays === 1 ? "day" : "days"}
                </span>
              </div>

              <span className="text-[15px] font-bold tabular-nums text-[#181C1B]">
                {formatIdr(group.subtotal)}
              </span>
            </div>

            <div className="mt-2.5 space-y-2">
              {group.items.map((item) => (
                <div
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-2 text-[14px]"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[#2B302E]">
                    <span className="font-medium">
                      {formatItemDisplayName(item.sku)}
                    </span>

                    {gate.isEditingQuantities ? (
                      <label className="inline-flex items-center gap-1.5">
                        <span className="sr-only">Quantity for {item.sku}</span>
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) =>
                            gate.updateItemQuantity(
                              item.key,
                              Number(e.target.value)
                            )
                          }
                          onBlur={gate.bumpRevision}
                          className="min-h-[38px] w-24 rounded-lg border border-[#1D6B57] bg-white px-2.5 py-1 text-right font-semibold tabular-nums text-[#181C1B]"
                        />
                        <span className="text-[#5C625F]">
                          × {formatIdr(item.unit_price)}
                        </span>
                      </label>
                    ) : (
                      <span className="tabular-nums text-[#5C625F]">
                        {formatNumber(item.quantity)} ×{" "}
                        {formatIdr(item.unit_price)}
                      </span>
                    )}
                  </div>

                  <span className="tabular-nums text-[#3B403E]">
                    {formatIdr(item.line_total)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Total & Budget Bar */}
      <div className="mt-5 border-t border-[#ECE8DF] pt-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[16px] font-bold text-[#181C1B]">Total</span>
          <span className="text-[24px] font-bold tabular-nums text-[#181C1B]">
            {formatIdr(gate.computedTotal)}
          </span>
        </div>

        <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#ECE8DF]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              gate.isOverBudget ? "bg-rose-600" : "bg-[#1D6B57]"
            }`}
            style={{
              width: `${Math.min(100, Math.max(4, gate.budgetPct))}%`,
            }}
          />
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[14px] tabular-nums text-[#4E5451]">
          <span>
            {gate.budgetPct}% of your {formatIdr(activeGate.budget)} budget ·
            saves {formatIdr(gate.savingsVsBaseline)} compared with your usual
            suppliers
          </span>
          {gate.isOverBudget && (
            <span className="font-semibold text-rose-700">Over budget</span>
          )}
        </div>
      </div>

      {/* Policy Warning Box with Confirmation Checkboxes */}
      {(activeGate.flags.length > 0 || gate.isOverBudget) && (
        <div className="mt-4 rounded-[14px] border border-[#F0D38C] bg-[#FFF3D4] p-4">
          <div className="text-[14px] font-bold text-[#4A3200]">
            {activeGate.flags.length === 1 && !gate.isOverBudget
              ? "Please double-check one thing"
              : "Please double-check these items"}
          </div>

          <div className="mt-2.5 space-y-2">
            {activeGate.flags.map((flag, idx) => {
              const flagKey = `${flag.code}-${idx}`;
              const checked = Boolean(gate.acknowledgedFlags[flagKey]);
              return (
                <label
                  key={flagKey}
                  className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-[14px] text-[#3B2800]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      gate.toggleFlag(flagKey, e.target.checked)
                    }
                    className="h-4 w-4 rounded border-[#B99648] accent-[#1D6B57]"
                  />
                  <span>{flag.message} I&apos;ve checked them.</span>
                </label>
              );
            })}

            {gate.isOverBudget && (
              <div className="flex items-center gap-2 text-[14px] font-medium text-rose-800">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Total exceeds your {formatIdr(activeGate.budget)} budget
                  limit.
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Primary Approve & Edit Quantities Buttons */}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!gate.allFlagsAcknowledged}
          onClick={gate.approve}
          className="min-h-[48px] rounded-[12px] bg-[#1D6B57] px-6 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#165545] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Approve &amp; place orders
        </button>

        <button
          type="button"
          onClick={() => gate.setIsEditingQuantities((prev) => !prev)}
          className="min-h-[48px] rounded-[12px] border border-[#D6D1C5] bg-white px-5 py-2.5 text-[15px] font-semibold text-[#181C1B] hover:bg-[#F5F2EA]"
        >
          {gate.isEditingQuantities ? "Done editing" : "Edit quantities"}
        </button>
      </div>

      {/* Ask for Changes Section */}
      <form
        onSubmit={gate.requestChanges}
        className="mt-6 border-t border-[#ECE8DF] pt-5"
      >
        <div className="text-[14px] font-bold text-[#181C1B]">
          Need something different? Ask for changes
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          {QUICK_CHANGE_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => gate.setChangeComment(chip.prompt)}
              className="min-h-[44px] rounded-[12px] border border-[#E2DDD2] bg-[#FAF8F3] px-3.5 py-2 text-[14px] font-medium text-[#2B302E] hover:border-[#1D6B57] hover:bg-white"
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            value={gate.changeComment}
            onChange={(e) => gate.setChangeComment(e.target.value)}
            placeholder='Or type it: "No supplier slower than 2 days"'
            aria-label="Request changes"
            className="min-h-[46px] flex-1 rounded-[12px] border border-[#D8D3C8] bg-white px-3.5 py-2 text-[14px] text-[#181C1B] placeholder:text-[#8E9491] focus:border-[#1D6B57] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!gate.changeComment.trim()}
            className="min-h-[46px] rounded-[12px] bg-[#1E2221] px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-[#313735] disabled:opacity-45"
          >
            Ask for changes
          </button>
        </div>
      </form>

      {/* Plan Fingerprint Footer */}
      <p className="mt-4 text-[13px] text-[#6E7471]">
        Plan fingerprint{" "}
        <code className="font-mono text-[#3B403E] transition-all">
          {formatFingerprint(gate.computedFingerprint)}
        </code>{" "}
        · Approval locks exactly what you see here. Any edit creates a new
        fingerprint.
      </p>
    </div>
  );
}
