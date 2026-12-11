"use client";

import { Package, Pause, Play, RotateCcw, StepForward } from "lucide-react";
import { TransportStatus } from "@/lib/transport";
import { TOP_NAV_TABS, TopNavTab } from "@/lib/mission-control/constants";
import { MockReplayControls } from "./hooks/use-mock-replay";

interface TopNavProps {
  activeTab: TopNavTab;
  onSelectTab: (tab: TopNavTab) => void;
  showHowItWorks: boolean;
  onToggleHowItWorks: () => void;
  isDemoMode: boolean;
  lastSeq: number;
  transportStatus: TransportStatus;
  replay: MockReplayControls;
}

export function TopNav({
  activeTab,
  onSelectTab,
  showHowItWorks,
  onToggleHowItWorks,
  isDemoMode,
  lastSeq,
  transportStatus,
  replay,
}: TopNavProps) {
  return (
    <header className="border-b border-[#E5E0D5] bg-[#FAF8F3]">
      <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E6F4EF] text-[#1D6B57]">
              <Package className="h-4 w-4" />
            </div>
            <span className="text-[17px] font-bold tracking-tight text-[#181C1B]">
              ProcureFlow
            </span>
          </div>

          <nav aria-label="Primary" className="flex items-center gap-1">
            {TOP_NAV_TABS.map((tab) => {
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onSelectTab(tab)}
                  className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-[14px] font-medium transition-colors ${
                    isActive
                      ? "bg-[#E6F4EF] font-semibold text-[#1D6B57]"
                      : "text-[#5C625F] hover:bg-[#EDE9DF] hover:text-[#181C1B]"
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleHowItWorks}
            aria-pressed={showHowItWorks}
            className={`min-h-[44px] rounded-xl border px-4 py-2 text-[14px] font-semibold transition-colors ${
              showHowItWorks
                ? "border-[#1D6B57] bg-[#1D6B57] text-white"
                : "border-[#D6D1C5] bg-white text-[#181C1B] hover:bg-[#F2EFE8]"
            }`}
          >
            {showHowItWorks ? "Hide how it works" : "Show how it works"}
          </button>

          <button
            type="button"
            onClick={replay.restart}
            className="min-h-[44px] rounded-xl border border-[#D6D1C5] bg-white px-4 py-2 text-[14px] font-medium text-[#3B403E] hover:bg-[#F2EFE8]"
          >
            Demo workspace · Reset
          </button>
        </div>
      </div>

      {/* Optional ?demo=1 Playback Bar */}
      {isDemoMode && (
        <div className="border-t border-[#E5E0D5] bg-[#EFECE3] px-4 py-2 sm:px-6">
          <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="font-medium tabular-nums text-[#4E5451]">
              Demo playback · Step {lastSeq} of {replay.totalEvents}
            </span>
            <div className="flex items-center gap-1.5">
              {transportStatus === "paused" ? (
                <button
                  type="button"
                  onClick={replay.resume}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#1D6B57] px-3 py-1 font-semibold text-white"
                >
                  <Play className="h-3.5 w-3.5" /> Resume
                </button>
              ) : (
                <button
                  type="button"
                  onClick={replay.pause}
                  disabled={transportStatus !== "connected"}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#CFCBC0] bg-white px-3 py-1 font-medium text-[#181C1B] disabled:opacity-40"
                >
                  <Pause className="h-3.5 w-3.5" /> Pause
                </button>
              )}

              <button
                type="button"
                onClick={replay.stepOnce}
                disabled={transportStatus !== "paused"}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#CFCBC0] bg-white px-3 py-1 font-medium text-[#181C1B] disabled:opacity-40"
              >
                <StepForward className="h-3.5 w-3.5" /> Step
              </button>

              <button
                type="button"
                onClick={replay.restart}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#CFCBC0] bg-white px-3 py-1 font-medium text-[#181C1B]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Restart
              </button>

              <div className="ml-1 flex rounded-lg border border-[#CFCBC0] bg-white p-0.5 tabular-nums">
                {[1, 2, 5].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => replay.setPlaybackSpeed(s)}
                    className={`rounded-md px-2 py-0.5 font-semibold ${
                      replay.speed === s
                        ? "bg-[#1D6B57] text-white"
                        : "text-[#5C625F]"
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
