import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MockTransport, parseJsonlFixture } from "../lib/transport/mock-transport";
import type { TransportStatus } from "../lib/transport/types";
import { applyRunEvent, createInitialRunState } from "./use-run-store";

const FIXTURE_PATH = path.resolve(
  __dirname,
  "..",
  "..",
  "..",
  "contracts",
  "fixtures",
  "golden-run.events.jsonl"
);

describe("parseJsonlFixture & applyRunEvent", () => {
  it("replays the golden-run fixture deterministically", () => {
    const raw = readFileSync(FIXTURE_PATH, "utf-8");
    const lines = parseJsonlFixture(raw);
    expect(lines.length).toBe(55);

    let state = createInitialRunState();
    for (const line of lines) {
      state = applyRunEvent(state, line.event);
    }

    expect(state.lastSeq).toBe(55);
    expect(state.runStatus).toBe("completed");
    expect(state.committedPOs.length).toBeGreaterThan(0);
    expect(state.runSummary).not.toBeNull();
    expect(state.replanInfo).not.toBeNull();
    expect(state.parsedSpec?.max_lead_time_days).toBe(2);

    // Duplicate/out-of-order events must be ignored
    const duplicate = applyRunEvent(state, lines[0].event);
    expect(duplicate).toBe(state);
  });

  it("throws contextual error on malformed fixture line", () => {
    expect(() => parseJsonlFixture('{"delay_ms": 10}\n')).toThrow(/line 1/);
  });
});

describe("MockTransport", () => {
  it("supports pause, stepOnce, resume, and disconnect", () => {
    vi.useFakeTimers();
    const raw = readFileSync(FIXTURE_PATH, "utf-8");
    const lines = parseJsonlFixture(raw).slice(0, 4);

    const received: number[] = [];
    const statuses: TransportStatus[] = [];
    const transport = new MockTransport(lines, { speed: 1 });

    transport.connect(
      "run-1",
      (ev) => received.push(ev.seq),
      (st) => statuses.push(st)
    );

    expect(statuses).toEqual(["connecting"]);
    transport.pause();
    expect(statuses).toEqual(["connecting", "paused"]);

    transport.stepOnce();
    expect(received).toEqual([1]);
    expect(statuses).toEqual(["connecting", "paused"]);

    transport.resume();
    vi.runAllTimers();
    expect(received).toEqual([1, 2, 3, 4]);
    expect(statuses).toEqual(["connecting", "paused", "connected", "disconnected"]);

    transport.disconnect();
    vi.useRealTimers();
  });
});
