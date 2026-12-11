"use client";

import { useEffect, useState } from "react";
import { useRunStore } from "@/store/use-run-store";
import { ApprovalGateCard } from "./approval-gate-card";
import { CommittedOrdersCard } from "./committed-orders-card";
import { TopNavTab } from "@/lib/mission-control/constants";
import { formatIdr } from "@/lib/mission-control/formatters";
import { useDemoMode } from "./hooks/use-demo-mode";
import { useHowItWorks } from "./hooks/use-how-it-works";
import { useMockReplay } from "./hooks/use-mock-replay";
import { PlanGraph } from "./plan-graph";
import { ProgressTimeline } from "./progress-timeline";
import { RequestSummaryCard } from "./request-summary-card";
import { PreparingPlanCard, RunErrorCard } from "./run-status-cards";
import { SecondaryTabView } from "./secondary-tab-view";
import { TopNav } from "./top-nav";

/**
 * Top-level Purchasing Desk orchestrator.
 * Connects store state and replay/storage hooks to focused UI sections.
 */
export function MissionControl() {
  const [activeTab, setActiveTab] = useState<TopNavTab>("Purchasing");
  const isDemoMode = useDemoMode();
  const [showHowItWorks, toggleHowItWorks] = useHowItWorks();
  const [changesRequestedNote, setChangesRequestedNote] = useState<
    string | null
  >(null);
  const [fingerprintOverride, setFingerprintOverride] = useState<
    string | undefined
  >(undefined);
  const [dismissedToastGateId, setDismissedToastGateId] = useState<
    string | null
  >(null);

  const replay = useMockReplay(2);

  const transportStatus = useRunStore((s) => s.transportStatus);
  const runStatus = useRunStore((s) => s.runStatus);
  const lastSeq = useRunStore((s) => s.lastSeq);
  const goal = useRunStore((s) => s.goal);
  const parsedSpec = useRunStore((s) => s.parsedSpec);
  const nodeStates = useRunStore((s) => s.nodeStates);
  const toolCalls = useRunStore((s) => s.toolCalls);
  const activeGate = useRunStore((s) => s.activeGate);
  const replanInfo = useRunStore((s) => s.replanInfo);
  const committedPOs = useRunStore((s) => s.committedPOs);
  const runSummary = useRunStore((s) => s.runSummary);
  const runFailure = useRunStore((s) => s.runFailure);

  const showApprovalToast =
    Boolean(activeGate) && activeGate?.gate_id !== dismissedToastGateId;

  // Auto-hide approval toast after 4s without calling setState synchronously in effect body
  useEffect(() => {
    if (!activeGate) return;
    const gateId = activeGate.gate_id;
    const timer = setTimeout(() => setDismissedToastGateId(gateId), 4000);
    return () => clearTimeout(timer);
  }, [activeGate]);

  // Sync browser tab title with run lifecycle
  useEffect(() => {
    if (activeGate) {
      document.title = "Needs your approval — ProcureFlow";
    } else if (runStatus === "completed") {
      document.title = "Orders placed — ProcureFlow";
    } else {
      document.title = "ProcureFlow — Purchasing Desk";
    }
  }, [activeGate, runStatus]);

  const handleRestart = () => {
    setChangesRequestedNote(null);
    setFingerprintOverride(undefined);
    setDismissedToastGateId(null);
    replay.restart();
  };

  const handleChangesRequested = (note: string) => {
    setChangesRequestedNote(note);
    setFingerprintOverride(undefined);
  };

  return (
    <div className="min-h-screen bg-[#F5F2EA] text-[15px] text-[#181C1B]">
      {/* Accessible Live Region for Approval Gate Announcements */}
      <div aria-live="polite" className="sr-only">
        {activeGate
          ? `Purchase request ready for your approval. Total ${formatIdr(activeGate.total)}.`
          : ""}
      </div>

      {showApprovalToast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-[#1D6B57]/30 bg-[#181C1B] px-4 py-3 text-[14px] font-medium text-white shadow-lg">
          Purchase request ready for your approval.
        </div>
      )}

      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        showHowItWorks={showHowItWorks}
        onToggleHowItWorks={toggleHowItWorks}
        isDemoMode={isDemoMode}
        lastSeq={lastSeq}
        transportStatus={transportStatus}
        replay={{ ...replay, restart: handleRestart }}
      />

      <main className="mx-auto max-w-[1320px] space-y-6 px-4 py-6 sm:px-6">
        {showHowItWorks && (
          <PlanGraph
            onHide={toggleHowItWorks}
            fingerprintOverride={fingerprintOverride}
          />
        )}

        {activeTab === "Purchasing" ? (
          <>
            <RequestSummaryCard
              goal={goal}
              parsedSpec={parsedSpec}
              runStatus={runStatus}
            />

            <div className="grid grid-cols-1 items-start gap-6 min-[900px]:grid-cols-[380px_1fr]">
              <ProgressTimeline
                hasActiveGate={Boolean(activeGate)}
                runStatus={runStatus}
                nodeStates={nodeStates}
                toolCalls={toolCalls}
                replanReason={replanInfo?.reason}
              />

              <section aria-label="Purchase request">
                {activeGate ? (
                  <ApprovalGateCard
                    key={activeGate.gate_id}
                    activeGate={activeGate}
                    onResumeTransport={replay.resume}
                    onChangesRequested={handleChangesRequested}
                    onFingerprintChange={setFingerprintOverride}
                  />
                ) : committedPOs.length > 0 || runSummary ? (
                  <CommittedOrdersCard
                    committedPOs={committedPOs}
                    runSummary={runSummary}
                  />
                ) : runFailure ? (
                  <RunErrorCard
                    message={runFailure.message}
                    onRetry={handleRestart}
                  />
                ) : (
                  <PreparingPlanCard
                    changesRequestedNote={changesRequestedNote}
                    hasReplanInfo={Boolean(replanInfo)}
                  />
                )}
              </section>
            </div>
          </>
        ) : (
          <SecondaryTabView
            activeTab={activeTab}
            committedCount={committedPOs.length}
            onBackToPurchasing={() => setActiveTab("Purchasing")}
          />
        )}
      </main>
    </div>
  );
}
