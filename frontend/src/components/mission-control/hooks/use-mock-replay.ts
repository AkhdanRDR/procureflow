"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MockTransport,
  parseJsonlFixture,
  RecordedFixtureLine,
} from "@/lib/transport";
import { useRunStore } from "@/store/use-run-store";
import { DEMO_RUN_ID } from "@/lib/mission-control/constants";

export interface MockReplayControls {
  speed: number;
  totalEvents: number;
  restart: () => void;
  pause: () => void;
  resume: () => void;
  stepOnce: () => void;
  setPlaybackSpeed: (nextSpeed: number) => void;
}

/**
 * Manages the `MockTransport` lifecycle and NDJSON fixture loading for demo playback.
 * Isolates transport imperative calls from UI components.
 */
export function useMockReplay(initialSpeed = 2): MockReplayControls {
  const transportRef = useRef<MockTransport | null>(null);
  const linesRef = useRef<RecordedFixtureLine[]>([]);

  const [speed, setSpeed] = useState<number>(initialSpeed);
  const [totalEvents, setTotalEvents] = useState<number>(55);

  const setTransportStatus = useRunStore((s) => s.setTransportStatus);
  const resetRun = useRunStore((s) => s.resetRun);
  const applyEvent = useRunStore((s) => s.applyEvent);

  const startReplay = useCallback(
    (lines: RecordedFixtureLine[], playbackSpeed: number) => {
      transportRef.current?.disconnect();
      resetRun();

      const transport = new MockTransport(lines, { speed: playbackSpeed });
      transportRef.current = transport;
      transport.connect(DEMO_RUN_ID, applyEvent, setTransportStatus);
    },
    [applyEvent, resetRun, setTransportStatus]
  );

  useEffect(() => {
    let active = true;

    async function loadFixture() {
      try {
        const res = await fetch("/api/mock-events");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = await res.text();
        if (!active) return;

        const parsed = parseJsonlFixture(raw);
        linesRef.current = parsed;
        setTotalEvents(parsed.length);
        startReplay(parsed, initialSpeed);
      } catch {
        // Handled cleanly via empty state when fixture endpoint is unavailable
      }
    }

    loadFixture();
    return () => {
      active = false;
      transportRef.current?.disconnect();
    };
  }, [initialSpeed, startReplay]);

  const restart = useCallback(() => {
    startReplay(linesRef.current, speed);
  }, [speed, startReplay]);

  const pause = useCallback(() => {
    transportRef.current?.pause();
  }, []);

  const resume = useCallback(() => {
    transportRef.current?.resume();
  }, []);

  const stepOnce = useCallback(() => {
    transportRef.current?.stepOnce();
  }, []);

  const setPlaybackSpeed = useCallback((nextSpeed: number) => {
    setSpeed(nextSpeed);
    transportRef.current?.setSpeed(nextSpeed);
  }, []);

  return {
    speed,
    totalEvents,
    restart,
    pause,
    resume,
    stepOnce,
    setPlaybackSpeed,
  };
}
