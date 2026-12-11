import {
  EventTransport,
  RecordedFixtureLine,
  RunEvent,
  TransportStatus,
} from "./types";

/** Configuration options for `MockTransport`. */
export interface MockTransportOptions {
  /**
   * Playback speed multiplier.
   * - `1`: real-time fixture delays (~31s for golden run)
   * - `2`: 2x faster (default)
   * - `0`: instant (0ms delay between events)
   */
  speed?: number;
}

/**
 * Parses an NDJSON fixture string into validated `RecordedFixtureLine` entries.
 * Throws a contextual error with the 1-based line number if any line is invalid.
 */
export function parseJsonlFixture(rawJsonl: string): RecordedFixtureLine[] {
  const results: RecordedFixtureLine[] = [];
  const rawLines = rawJsonl.split("\n");

  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid JSON on fixture line ${i + 1}: ${detail}`);
    }

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as RecordedFixtureLine).delay_ms !== "number" ||
      typeof (parsed as RecordedFixtureLine).event !== "object" ||
      (parsed as RecordedFixtureLine).event === null ||
      typeof (parsed as RecordedFixtureLine).event.seq !== "number"
    ) {
      throw new Error(
        `Malformed RecordedFixtureLine on fixture line ${i + 1}: expected { delay_ms, event.seq }`
      );
    }

    results.push(parsed as RecordedFixtureLine);
  }

  return results;
}

/**
 * In-memory `EventTransport` that replays recorded `.events.jsonl` fixtures
 * with support for variable playback speed, pause/resume, and single-stepping.
 */
export class MockTransport implements EventTransport {
  private readonly lines: RecordedFixtureLine[];
  private speed: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private currentIndex = 0;
  private isPaused = false;
  private isStopped = true;
  private hasConnected = false;

  private onEventCb: ((event: RunEvent) => void) | null = null;
  private onStatusCb?: (status: TransportStatus) => void;

  constructor(lines: RecordedFixtureLine[], options: MockTransportOptions = {}) {
    // Sort defensively so out-of-order fixture lines still replay deterministically.
    this.lines = [...lines].sort((a, b) => a.event.seq - b.event.seq);
    this.speed = normalizeSpeed(options.speed ?? 2);
  }

  /**
   * Starts replaying the fixture from `seq` index 0.
   * `_runId` is accepted to satisfy `EventTransport` and is unused for fixture replay.
   */
  connect(
    _runId: string,
    onEvent: (event: RunEvent) => void,
    onStatusChange?: (status: TransportStatus) => void
  ): void {
    this.disconnect();
    this.currentIndex = 0;
    this.isPaused = false;
    this.isStopped = false;
    this.hasConnected = false;
    this.onEventCb = onEvent;
    this.onStatusCb = onStatusChange;

    this.onStatusCb?.("connecting");
    this.scheduleNext();
  }

  /**
   * Updates the playback speed multiplier.
   * If playback is active and waiting on a timer, reschedules immediately so
   * long delays (e.g. approval gate pauses) respond to the new speed right away.
   */
  setSpeed(speed: number): void {
    this.speed = normalizeSpeed(speed);
    if (!this.isStopped && !this.isPaused && this.timer !== null) {
      this.clearTimer();
      this.scheduleNext();
    }
  }

  /** Pauses scheduled event emission without losing the current replay position. */
  pause(): void {
    if (this.isStopped || this.isPaused) return;
    this.isPaused = true;
    this.clearTimer();
    this.onStatusCb?.("paused");
  }

  /** Resumes scheduled event emission from the current replay position. */
  resume(): void {
    if (this.isStopped || !this.isPaused) return;
    this.isPaused = false;
    this.hasConnected = true;
    this.onStatusCb?.("connected");
    this.scheduleNext();
  }

  /** Emits the next single event immediately; useful for stepping through while paused. */
  stepOnce(): void {
    if (this.isStopped || this.currentIndex >= this.lines.length) return;
    this.clearTimer();

    if (!this.isPaused) {
      this.emitConnectedOnce();
    }
    const current = this.lines[this.currentIndex];
    this.currentIndex += 1;
    this.onEventCb?.(current.event);

    if (this.currentIndex >= this.lines.length) {
      this.finishStream();
    } else if (!this.isPaused) {
      this.scheduleNext();
    }
  }

  /** Stops playback, cancels any pending timer, and detaches callbacks. */
  disconnect(): void {
    const wasActive = !this.isStopped;
    this.isStopped = true;
    this.isPaused = false;
    this.hasConnected = false;
    this.clearTimer();

    if (wasActive) {
      this.onStatusCb?.("disconnected");
    }

    this.onEventCb = null;
    this.onStatusCb = undefined;
  }

  private scheduleNext(): void {
    if (this.isStopped || this.isPaused) return;

    if (this.currentIndex >= this.lines.length) {
      this.finishStream();
      return;
    }

    const current = this.lines[this.currentIndex];
    const delay =
      this.speed <= 0 ? 0 : Math.round(Math.max(0, current.delay_ms) / this.speed);

    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.isStopped || this.isPaused) return;

      this.emitConnectedOnce();
      this.currentIndex += 1;
      this.onEventCb?.(current.event);
      this.scheduleNext();
    }, delay);
  }

  private emitConnectedOnce(): void {
    if (this.hasConnected) return;
    this.hasConnected = true;
    this.onStatusCb?.("connected");
  }

  private finishStream(): void {
    this.isStopped = true;
    this.isPaused = false;
    this.clearTimer();
    this.onStatusCb?.("disconnected");
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

function normalizeSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed < 0) return 0;
  return speed;
}
