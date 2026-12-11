"use client";

import { useMemo, useState } from "react";
import { useRunStore } from "@/store/use-run-store";
import { DEMO_RUN_ID, DEMO_WORKSPACE_ID } from "@/lib/mission-control/constants";
import {
  ApprovalGateData,
  areAllFlagsAcknowledged,
  computeGateFingerprint,
  computeGateLineItems,
  computeGateTotal,
  groupItemsBySupplier,
} from "@/lib/mission-control/gate-logic";

interface UseApprovalGateParams {
  activeGate: ApprovalGateData;
  onResumeTransport: () => void;
  onChangesRequested: (note: string) => void;
  onFingerprintChange?: (fingerprint: string) => void;
}

/**
 * Encapsulates local interactive state and submission handlers for a single approval gate.
 * Mounts keyed by `gate_id` so switching/replanned gates reset state automatically.
 */
export function useApprovalGate({
  activeGate,
  onResumeTransport,
  onChangesRequested,
  onFingerprintChange,
}: UseApprovalGateParams) {
  const [selectedPlanOverride, setSelectedPlanOverride] = useState<string | null>(
    null
  );
  const [acknowledgedFlags, setAcknowledgedFlags] = useState<
    Record<string, boolean>
  >({});
  const [isEditingQuantities, setIsEditingQuantities] = useState(false);
  const [editedQuantities, setEditedQuantities] = useState<
    Record<string, number>
  >({});
  const [localRevisionOffset, setLocalRevisionOffset] = useState(0);
  const [changeComment, setChangeComment] = useState("");

  const transportStatus = useRunStore((s) => s.transportStatus);
  const lastSeq = useRunStore((s) => s.lastSeq);
  const applyEvent = useRunStore((s) => s.applyEvent);

  const activePlanId =
    selectedPlanOverride ?? activeGate.selected_plan_id ?? "balanced";

  const computedItems = useMemo(
    () => computeGateLineItems(activeGate, editedQuantities),
    [activeGate, editedQuantities]
  );

  const computedTotal = useMemo(
    () =>
      computeGateTotal(
        activeGate,
        activePlanId,
        selectedPlanOverride,
        editedQuantities,
        computedItems
      ),
    [
      activeGate,
      activePlanId,
      selectedPlanOverride,
      editedQuantities,
      computedItems,
    ]
  );

  const computedFingerprint = useMemo(
    () =>
      computeGateFingerprint(
        activeGate,
        localRevisionOffset,
        selectedPlanOverride
      ),
    [activeGate, localRevisionOffset, selectedPlanOverride]
  );

  const supplierGroups = useMemo(
    () => groupItemsBySupplier(activeGate, computedItems),
    [activeGate, computedItems]
  );

  const allFlagsAcknowledged = useMemo(
    () => areAllFlagsAcknowledged(activeGate, acknowledgedFlags),
    [activeGate, acknowledgedFlags]
  );

  const selectPlan = (planId: string) => {
    const nextRevision = localRevisionOffset + 1;
    setSelectedPlanOverride(planId);
    setLocalRevisionOffset(nextRevision);
    onFingerprintChange?.(
      computeGateFingerprint(activeGate, nextRevision, planId)
    );
  };

  const toggleFlag = (flagKey: string, checked: boolean) => {
    setAcknowledgedFlags((prev) => ({ ...prev, [flagKey]: checked }));
  };

  const updateItemQuantity = (itemKey: string, quantity: number) => {
    setEditedQuantities((prev) => ({
      ...prev,
      [itemKey]: Math.max(1, quantity || 1),
    }));
  };

  const bumpRevision = () => {
    const nextRevision = localRevisionOffset + 1;
    setLocalRevisionOffset(nextRevision);
    onFingerprintChange?.(
      computeGateFingerprint(activeGate, nextRevision, selectedPlanOverride)
    );
  };

  const approve = () => {
    if (transportStatus === "paused") {
      onResumeTransport();
    }
    applyEvent({
      event_id: crypto.randomUUID(),
      seq: lastSeq + 1,
      type: "approved",
      run_id: DEMO_RUN_ID,
      workspace_id: DEMO_WORKSPACE_ID,
      ts: new Date().toISOString(),
      step_id: "approval_gate",
      data: {
        gate_id: activeGate.gate_id,
        payload_hash: computedFingerprint,
        approved_by: "you",
        approved_at: new Date().toISOString(),
      },
    });
  };

  const requestChanges = (e: React.FormEvent) => {
    e.preventDefault();
    const submitted = changeComment.trim();
    if (!submitted) return;

    onChangesRequested(submitted);
    setChangeComment("");

    if (transportStatus === "paused") {
      onResumeTransport();
    }
    applyEvent({
      event_id: crypto.randomUUID(),
      seq: lastSeq + 1,
      type: "rejected",
      run_id: DEMO_RUN_ID,
      workspace_id: DEMO_WORKSPACE_ID,
      ts: new Date().toISOString(),
      step_id: "approval_gate",
      data: {
        gate_id: activeGate.gate_id,
        comment: submitted,
        rejected_at: new Date().toISOString(),
        replan_count: 1,
      },
    });
  };

  const budgetPct = Math.round((computedTotal / activeGate.budget) * 100);
  const isOverBudget = computedTotal > activeGate.budget;
  const selectedPlan = activeGate.plans.find((p) => p.plan_id === activePlanId);

  return {
    activePlanId,
    supplierGroups,
    computedTotal,
    computedFingerprint,
    budgetPct,
    isOverBudget,
    savingsVsBaseline: selectedPlan?.savings_vs_baseline ?? 0,
    acknowledgedFlags,
    allFlagsAcknowledged,
    isEditingQuantities,
    setIsEditingQuantities,
    changeComment,
    setChangeComment,
    selectPlan,
    toggleFlag,
    updateItemQuantity,
    bumpRevision,
    approve,
    requestChanges,
  };
}
